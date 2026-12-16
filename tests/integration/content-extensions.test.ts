import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { saveAttachment, attachmentUsage, deleteAttachments } from "@/features/attachments/service";
import { attachmentUrl } from "@/features/attachments/media";
import { localizeExternalImages } from "@/features/attachments/localize";
import { commitRestore, exportBackupArchive, previewRestore, readBackupUpload, type BackupInput } from "@/features/import-export/backup-service";
import { commitKnowledgeBatch, commitQuestions, previewKnowledgeBatch, previewQuestions } from "@/features/import-export/import-service";
import { toCsv } from "@/features/import-export/csv";
import { unzipBatch } from "@/features/import-export/markdown-batch";
import { createKnowledge, getKnowledge } from "@/features/knowledge/service";
import { createQuestion, getQuestion } from "@/features/questions/service";
import { tinyPng } from "../support/images";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const count = async (u: string, table: string) =>
  (await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM ${tx.ident(table)} WHERE ${tx.owner()}`))[0].n;

describe("attachments", () => {
  it("sniffs the real type, deduplicates identical bytes and tracks where files are used", async () => {
    const u = await createUser();
    const a = await withUser(u, (tx) => saveAttachment(tx, u, tinyPng(1), "a.png"));
    const again = await withUser(u, (tx) => saveAttachment(tx, u, tinyPng(1), "copy.png"));
    expect(again).toMatchObject({ id: a.id, deduplicated: true, mime: "image/png" });
    await expect(withUser(u, (tx) => saveAttachment(tx, u, strToU8("<svg onload=alert(1)>"), "x.svg"))).rejects.toMatchObject({ code: "VALIDATION" });

    const { id: qid } = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, answerMd: `看图 ![](${attachmentUrl(a.id)})` }));
    const usage = await withUser(u, (tx) => attachmentUsage(tx));
    expect(usage.get(a.id)).toEqual([expect.objectContaining({ kind: "question", id: qid })]);
    await expect(withUser(u, (tx) => deleteAttachments(tx, [a.id]))).rejects.toMatchObject({ code: "CONFLICT" });

    // Another account cannot read or delete it.
    const other = await createUser("other");
    expect(await withUser(other, (tx) => deleteAttachments(tx, [a.id], true))).toBe(0);
    expect(await count(u, "attachments")).toBe(1);
  });

  it("archives external images through the injected fetcher and rewrites only image references", async () => {
    const u = await createUser();
    const url = "https://img.example.com/cache.png";
    await withUser(u, (tx) =>
      createQuestion(tx, u, { ...QUESTION, answerMd: `![图](${url}) 以及 [原图链接](${url}) ![坏](https://img.example.com/404.png)` }),
    );
    const res = await localizeExternalImages(u, async (target) => {
      if (target.endsWith("404.png")) throw new Error("not found");
      return { bytes: tinyPng(9) };
    });
    expect(res).toMatchObject({ found: 2, saved: 1, updatedQuestions: 1 });
    expect(res.failed).toHaveLength(1);
    const [q] = await withUser(u, (tx) => tx<{ answerMd: string }[]>`SELECT answer_md FROM questions WHERE ${tx.owner()}`);
    expect(q.answerMd).toMatch(/^!\[图\]\(\/api\/attachments\/[0-9a-f-]{36}\) 以及 \[原图链接\]\(https:\/\/img\.example\.com\/cache\.png\)/);
  });
});

describe("question knowledge title links", () => {
  it("links exact titles in the current account and preserves links on a legacy overwrite", async () => {
    const u = await createUser();
    const knowledge = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "Java｜JMM" }));
    const text = toCsv(["external_id", "prompt", "answer_md", "knowledge_titles"], [["java-link-1", "解释安全发布", "参考答案", "Java｜JMM"]]);
    const source = { format: "csv" as const, text };
    const preview = await withUser(u, (tx) => previewQuestions(tx, source));
    expect(preview.errors).toEqual([]);
    expect(preview.rows[0].knowledgeTitles).toEqual(["Java｜JMM"]);
    await withUser(u, (tx) => commitQuestions(tx, u, { requestId: randomUUID(), source, fileName: "q.csv", decisions: {}, defaultDecision: "skip" }));
    const [q] = await withUser(u, (tx) => tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()}`);
    const links = await withUser(u, (tx) => tx<{ knowledgeId: string }[]>`SELECT knowledge_id FROM question_knowledge WHERE ${tx.owner()} AND question_id = ${q.id}`);
    expect(links.map((l) => l.knowledgeId)).toEqual([knowledge.id]);
    const legacy = toCsv(["external_id", "prompt", "answer_md"], [["java-link-1", "解释安全发布", "更新答案"]]);
    await withUser(u, (tx) => commitQuestions(tx, u, { requestId: randomUUID(), source: { format: "csv", text: legacy }, fileName: "old.csv", decisions: {}, defaultDecision: "overwrite" }));
    expect(await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM question_knowledge WHERE ${tx.owner()}`)).toMatchObject([{ n: 1 }]);
  });

  it("reports missing and ambiguous titles before import, without reading other accounts", async () => {
    const u = await createUser();
    const other = await createUser("other");
    await withUser(other, (tx) => createKnowledge(tx, other, { ...KNOWLEDGE, title: "Java｜只在他人账户" }));
    const missing = { format: "csv" as const, text: toCsv(["prompt", "answer_md", "knowledge_titles"], [["问题", "答案", "Java｜只在他人账户"]]) };
    expect((await withUser(u, (tx) => previewQuestions(tx, missing))).errors[0].message).toContain("找不到");
    await expect(withUser(u, (tx) => commitQuestions(tx, u, { requestId: randomUUID(), source: missing, fileName: "q.csv", decisions: {}, defaultDecision: "skip" }))).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await count(u, "questions")).toBe(0);
    await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "Java｜重名" }));
    await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "Java｜重名" }));
    const ambiguous = { format: "csv" as const, text: toCsv(["prompt", "answer_md", "knowledge_titles"], [["问题", "答案", "Java｜重名"]]) };
    expect((await withUser(u, (tx) => previewQuestions(tx, ambiguous))).errors[0].message).toContain("多个同名");
  });
});

describe("Excel import", () => {
  it("previews and imports the sample workbook made by a third-party writer", async () => {
    const u = await createUser();
    const data = readFileSync("fixtures/questions-sample.xlsx").toString("base64");
    const preview = await withUser(u, (tx) => previewQuestions(tx, { format: "xlsx", data }));
    expect(preview.fatal).toBeUndefined();
    expect(preview.errors).toEqual([]);
    expect(preview.rows).toHaveLength(20);
    const requestId = randomUUID();
    const commit = () =>
      withUser(u, (tx) => commitQuestions(tx, u, { requestId, source: { format: "xlsx", data }, fileName: "s.xlsx", decisions: {}, defaultDecision: "skip" }));
    expect(await commit()).toMatchObject({ created: 20, replayed: false });
    expect(await commit()).toMatchObject({ created: 20, replayed: true });
    expect(await count(u, "questions")).toBe(20);
  });

  it("rejects files that are not workbooks with a readable message", async () => {
    const u = await createUser();
    const preview = await withUser(u, (tx) => previewQuestions(tx, { format: "xlsx", data: Buffer.from("not a zip").toString("base64") }));
    expect(preview.fatal).toMatch(/不是有效的 Excel/);
  });
});

describe("batch Markdown / ZIP import", () => {
  it("previews and persists each file taxonomy, with common topic override and additive tags", async () => {
    const u = await createUser();
    const files = [
      { path: "jvm.md", bytes: strToU8("---\ntopic: Java JVM\ntags: [Java, JVM]\n---\n# 内存模型\n\n一句总结。\n\n## 规则\n正文") },
      { path: "sql.md", bytes: strToU8("---\ntopic: Java 数据库\ntags: [Java, SQL]\n---\n# 数据库事务\n\n一句总结。\n\n## 规则\n正文") },
    ];
    const preview = await withUser(u, (tx) => previewKnowledgeBatch(tx, files));
    expect(preview.docs.find((d) => d.title === "内存模型")).toMatchObject({ topic: "Java JVM", tags: ["Java", "JVM"] });
    expect(preview.docs.find((d) => d.title === "数据库事务")).toMatchObject({ topic: "Java 数据库", tags: ["Java", "SQL"] });
    const input = { requestId: randomUUID(), files, fileName: "java.zip", skip: [], topic: "", tags: ["java", "导入"] };
    expect(await withUser(u, (tx) => commitKnowledgeBatch(tx, u, input))).toMatchObject({ created: 2, failed: 0 });
    const rows = await withUser(u, (tx) => tx<{ id: string; title: string }[]>`SELECT id, title FROM knowledge_items WHERE ${tx.owner()}`);
    for (const row of rows) {
      const detail = await withUser(u, (tx) => getKnowledge(tx, row.id));
      expect(detail!.topicName).toBe(row.title === "内存模型" ? "Java JVM" : "Java 数据库");
      expect(detail!.tags.map((t) => t.name).sort()).toEqual(["Java", row.title === "内存模型" ? "JVM" : "SQL", "导入"].sort());
      expect(detail!.bodyMd).not.toContain("topic:");
    }
    const override = await createUser("override");
    await withUser(override, (tx) => commitKnowledgeBatch(tx, override, { ...input, requestId: randomUUID(), topic: "统一专题" }));
    const [overridden] = await withUser(override, (tx) => tx<{ id: string }[]>`SELECT id FROM knowledge_items WHERE ${tx.owner()}`);
    expect((await withUser(override, (tx) => getKnowledge(tx, overridden.id)))!.topicName).toBe("统一专题");
  });

  it("does not write partial data when merged tags exceed the limit", async () => {
    const u = await createUser();
    const files = [
      { path: "a.md", bytes: strToU8("# 无标签\n\n总结\n\n正文") },
      { path: "b.md", bytes: strToU8("---\ntags: [Java, JVM]\n---\n# 有标签\n\n总结\n\n正文") },
    ];
    await expect(withUser(u, (tx) => commitKnowledgeBatch(tx, u, {
      requestId: randomUUID(), files, fileName: "x.zip", skip: [], topic: "", tags: Array.from({ length: 9 }, (_, i) => `extra${i}`),
    }))).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await count(u, "knowledge_items")).toBe(0);
  });

  const zip = () =>
    zipSync({
      "notes/缓存.md": strToU8("# HTTP 缓存\n\n强缓存与协商缓存。\n\n## 图\n\n![流程](../img/flow.png)\n![[cache.png]]\n![缺失](missing.png)"),
      "notes/tcp.md": strToU8("# TCP\n\n三次握手。\n\n正文"),
      "img/flow.png": tinyPng(1),
      "attachments/cache.png": tinyPng(2),
      "__MACOSX/._x.md": strToU8("junk"),
    });

  it("resolves relative and Obsidian image references, skips chosen files, imports once", async () => {
    const u = await createUser();
    await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "TCP" }));
    const { files, fatal } = unzipBatch(zip());
    expect(fatal).toBeUndefined();
    const preview = await withUser(u, (tx) => previewKnowledgeBatch(tx, files));
    const cache = preview.docs.find((d) => d.title === "HTTP 缓存")!;
    expect(cache).toMatchObject({ imagesFound: 2, imagesMissing: ["missing.png"], duplicateOf: null });
    expect(preview.docs.find((d) => d.title === "TCP")!.duplicateOf).toMatchObject({ title: "TCP" });

    const requestId = randomUUID();
    const commit = () =>
      withUser(u, (tx) => commitKnowledgeBatch(tx, u, { requestId, files, fileName: "notes.zip", skip: ["notes/tcp.md"], topic: "网络", tags: ["导入"] }));
    expect(await commit()).toMatchObject({ created: 1, skipped: 1, images: 2, missingImages: 1, replayed: false });
    expect(await commit()).toMatchObject({ created: 1, replayed: true });
    expect(await count(u, "knowledge_items")).toBe(2);
    expect(await count(u, "attachments")).toBe(2);
    const [k] = await withUser(u, (tx) => tx<{ id: string }[]>`SELECT id FROM knowledge_items WHERE ${tx.owner()} AND title = 'HTTP 缓存'`);
    const detail = await withUser(u, (tx) => getKnowledge(tx, k.id));
    expect(detail!.bodyMd.match(/\/api\/attachments\/[0-9a-f-]{36}/g)).toHaveLength(2);
    expect(detail!.bodyMd).toContain("![缺失](missing.png)");
    expect(detail!.topicName).toBe("网络");
  });

  it("refuses archives without Markdown files", async () => {
    const u = await createUser();
    const { files } = unzipBatch(zipSync({ "a.png": tinyPng() }));
    const preview = await withUser(u, (tx) => previewKnowledgeBatch(tx, files));
    expect(preview.fatal).toMatch(/没有找到 \.md/);
  });
});

describe("backup v2: archive with attachments, merge restore", () => {
  async function seed(u: string) {
    const img = await withUser(u, (tx) => saveAttachment(tx, u, tinyPng(7), "diagram.png"));
    const { id: kid } = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, bodyMd: `![d](${attachmentUrl(img.id)})` }));
    const { id: qid } = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, externalId: "q-1", knowledgeIds: [kid] }));
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "只在备份里的题", externalId: "q-2" }));
    return { img, kid, qid };
  }
  const upload = async (zip: Uint8Array) => await readBackupUpload(zip) as BackupInput;

  it("restores attachments into an empty account and rewrites their URLs", async () => {
    const a = await createUser("a");
    const { img } = await seed(a);
    const input = await upload(await exportBackupArchive(a));
    expect(input.files.size).toBe(1);
    const c = await createUser("c");
    const res = await withUser(c, (tx) => commitRestore(tx, c, input, randomUUID()));
    expect(res.counts).toMatchObject({ questions: 2, knowledge_items: 1, attachments: 1 });
    const [k] = await withUser(c, (tx) => tx<{ bodyMd: string }[]>`SELECT body_md FROM knowledge_items WHERE ${tx.owner()}`);
    const newId = /\/api\/attachments\/([0-9a-f-]{36})/.exec(k.bodyMd)![1];
    expect(newId).not.toBe(img.id);
    const [file] = await withUser(c, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM attachments WHERE ${tx.owner()} AND id = ${newId}`);
    expect(file.n).toBe(1);
  });

  it("detects a corrupted attachment before writing", async () => {
    const a = await createUser("a");
    await seed(a);
    const input = await upload(await exportBackupArchive(a));
    const [key] = [...input.files.keys()];
    input.files.set(key, tinyPng(99));
    const c = await createUser("c");
    const preview = await withUser(c, (tx) => previewRestore(tx, input));
    expect(preview.ok).toBe(false);
    expect(preview.errors.join()).toMatch(/已损坏/);
  });

  it("merges into a non-empty account: duplicates follow the decision, everything else is added", async () => {
    const a = await createUser("a");
    await seed(a);
    const archive = await exportBackupArchive(a);
    const input = await upload(archive);

    const b = await createUser("b");
    const { qid: bq } = await seed(b); // same content → same attachment digest, same external ids/titles
    await withUser(b, (tx) => tx`UPDATE questions SET answer_md = '本地改过的答案' WHERE ${tx.owner()} AND id = ${bq}`);
    const preview = await withUser(b, (tx) => previewRestore(tx, input));
    expect(preview).toMatchObject({ ok: true, accountEmpty: false, matches: { questions: 2, knowledge: 1 } });

    const skip = await withUser(b, (tx) => commitRestore(tx, b, input, randomUUID(), { mode: "merge", duplicates: "skip" }));
    expect(skip.merged).toMatchObject({ questions: 2, knowledge: 1, skipped: 3, overwritten: 0 });
    expect(skip.counts).toMatchObject({ questions: 0, knowledge_items: 0, attachments: 0 });
    expect((await withUser(b, (tx) => getQuestion(tx, bq)))!.answerMd).toBe("本地改过的答案");

    const over = await withUser(b, (tx) => commitRestore(tx, b, input, randomUUID(), { mode: "merge", duplicates: "overwrite" }));
    expect(over.merged.overwritten).toBe(3);
    expect((await withUser(b, (tx) => getQuestion(tx, bq)))!.answerMd).toBe(QUESTION.answerMd);

    const both = await withUser(b, (tx) => commitRestore(tx, b, input, randomUUID(), { mode: "merge", duplicates: "keep_both" }));
    expect(both.counts).toMatchObject({ questions: 2, knowledge_items: 1 });
    expect(await count(b, "questions")).toBe(4);
    // Conflicting external ids are cleared on the copies; topics/tags merge by name.
    const ext = await withUser(b, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.owner()} AND external_id IS NULL`);
    expect(ext[0].n).toBe(2);
    expect(await count(b, "topics")).toBe(1);
  });
});
