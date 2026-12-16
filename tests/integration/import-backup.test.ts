import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { commitCsv, previewCsv } from "@/features/import-export/import-service";
import { commitRestore, exportBackup, previewRestore } from "@/features/import-export/backup-service";
import { createKnowledge } from "@/features/knowledge/service";
import { buildDailyQueue, createSession, openSessionView, rateItem } from "@/features/practice/service";
import { createQuestion, resetProgress } from "@/features/questions/service";
import { createExam, getExamView, rateExamItem, saveExamAnswer, submitExam } from "@/features/exams/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { listWrongBook } from "@/features/wrongbook/service";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const HEADER = "external_id,prompt,key_points_md,answer_md,topic,tags,difficulty,source_url,source_note";
function csvRows(n: number, offset = 0) {
  const lines = [HEADER];
  for (let i = offset; i < offset + n; i++) {
    lines.push(`q-${i},"第 ${i} 题，含逗号？","- 要点 ${i}","答案 ${i}\n第二行",专题${i % 4},标签A|标签${i % 3},${["easy", "medium", "hard"][i % 3]},,`);
  }
  return lines.join("\n");
}
const count = async (u: string, table: string) =>
  (await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM ${tx.ident(table)} WHERE ${tx.owner()}`))[0].n;

describe("CSV import", () => {
  it("imports 100 valid rows in one transaction; a retry returns the original result", async () => {
    const u = await createUser();
    const text = csvRows(100);
    const preview = await withUser(u, (tx) => previewCsv(tx, text));
    expect(preview.errors).toEqual([]);
    expect(preview.rows).toHaveLength(100);
    expect(await count(u, "questions")).toBe(0); // preview writes nothing

    const requestId = randomUUID();
    const input = { requestId, text, fileName: "q.csv", decisions: {}, defaultDecision: "skip" as const };
    const res = await withUser(u, (tx) => commitCsv(tx, u, input));
    expect(res).toMatchObject({ created: 100, overwritten: 0, skipped: 0, replayed: false });
    const retry = await withUser(u, (tx) => commitCsv(tx, u, input));
    expect(retry).toMatchObject({ created: 100, replayed: true });
    expect(await count(u, "questions")).toBe(100);
    expect(await count(u, "topics")).toBe(4);
    expect(await count(u, "tags")).toBe(4);
    expect(await count(u, "question_tags")).toBe(200);
  });

  it("refuses to commit a file with errors and writes nothing", async () => {
    const u = await createUser();
    const text = `${csvRows(5)}\nbad,题干,,答案,,,impossible,,`;
    const preview = await withUser(u, (tx) => previewCsv(tx, text));
    // Each generated row spans two physical lines (multi-line answer), so the bad row starts on line 12.
    expect(preview.errors).toEqual([expect.objectContaining({ line: 12, column: "difficulty" })]);
    await expect(
      withUser(u, (tx) => commitCsv(tx, u, { requestId: randomUUID(), text, fileName: null, decisions: {}, defaultDecision: "skip" })),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await count(u, "questions")).toBe(0);
    expect(await count(u, "topics")).toBe(0);
    expect(await count(u, "import_jobs")).toBe(0);
  });

  it("applies skip / overwrite / keep-both per row; overwrite keeps learning records", async () => {
    const u = await createUser();
    await withUser(u, (tx) => commitCsv(tx, u, { requestId: randomUUID(), text: csvRows(3), fileName: null, decisions: {}, defaultDecision: "skip" }));
    // Rate q-1 so it has a review state.
    const { sessionId } = await withUser(u, async (tx) => createSession(tx, u, "daily", await buildDailyQueue(tx, u, 3), {}));
    const items = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    const q1 = items.find((i) => i.prompt.includes("第 1 题"))!;
    await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: q1.id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0 }));

    const changed = csvRows(3).replace("答案 1\n", "新答案 1\n");
    const preview = await withUser(u, (tx) => previewCsv(tx, changed));
    expect(preview.duplicateCount).toBe(3);
    expect(preview.rows.every((r) => r.duplicate?.kind === "external_id")).toBe(true);
    const res = await withUser(u, (tx) =>
      commitCsv(tx, u, { requestId: randomUUID(), text: changed, fileName: null, decisions: { "4": "overwrite", "6": "keep_both" }, defaultDecision: "skip" }),
    );
    expect(res).toMatchObject({ created: 1, overwritten: 1, skipped: 1 });
    expect(res.answerChanged).toEqual([q1.questionId]);
    expect(await count(u, "questions")).toBe(4);
    const [over] = await withUser(u, (tx) => tx`SELECT answer_md FROM questions WHERE ${tx.owner()} AND id = ${q1.questionId}`);
    expect(over.answerMd).toBe("新答案 1\n第二行");
    expect(await count(u, "review_states")).toBe(1);
    expect(await count(u, "review_logs")).toBe(1);
    const copies = await withUser(u, (tx) => tx`SELECT external_id FROM questions WHERE ${tx.owner()} AND prompt LIKE '第 2 题%' ORDER BY created_at`);
    expect(copies.map((c) => c.externalId)).toEqual(["q-2", null]);
  });

  it("flags prompt duplicates without an external id as suspected duplicates", async () => {
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "进程和线程的区别？" }));
    const preview = await withUser(u, (tx) => previewCsv(tx, "prompt,answer_md\n\"  进程和线程的区别？\r\n\",答案\n"));
    expect(preview.rows[0].duplicate?.kind).toBe("prompt");
  });
});

describe("JSON backup and restore", () => {
  async function seedRichAccount(u: string) {
    const { id: kid } = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, tags: ["网络"] }));
    const qids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { id } = await withUser(u, (tx) =>
        createQuestion(tx, u, { ...QUESTION, prompt: `题 ${i}`, tags: ["HTTP", `t${i}`], knowledgeIds: i < 2 ? [kid] : [], externalId: `e${i}` }),
      );
      qids.push(id);
    }
    const { sessionId } = await withUser(u, async (tx) => createSession(tx, u, "daily", await buildDailyQueue(tx, u, 3), {}));
    for (const it of (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items) {
      await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: it.id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0 }));
    }
    await withUser(u, (tx) => resetProgress(tx, u, qids[2]));
    return { kid, qids };
  }

  it("restores content, links and review records into an empty account", async () => {
    const a = await createUser("a");
    await seedRichAccount(a);
    const raw = await exportBackup(a);
    const parsed = JSON.parse(raw);
    expect(parsed.schema_version).toBe(3);
    expect(parsed.counts).toMatchObject({ questions: 3, knowledge_items: 1, review_logs: 3, review_reset_events: 1, question_knowledge: 2 });
    expect(raw).not.toContain("password");

    const c = await createUser("c");
    const preview = await withUser(c, (tx) => previewRestore(tx, raw));
    expect(preview).toMatchObject({ ok: true, errors: [], accountEmpty: true });
    expect(await count(c, "questions")).toBe(0);

    const res = await withUser(c, (tx) => commitRestore(tx, c, raw, randomUUID()));
    expect(res.mode).toBe("empty");
    for (const [table, n] of Object.entries(res.counts)) {
      expect(n).toBe(parsed.counts[table]);
      expect(await count(c, table)).toBe(n);
    }

    // Links point to the restored knowledge item; ids are new; times are preserved.
    const links = await withUser(c, (tx) => tx`
      SELECT q.prompt, k.title FROM question_knowledge qk JOIN questions q ON q.id = qk.question_id
      JOIN knowledge_items k ON k.id = qk.knowledge_id WHERE ${tx.owner("qk")} ORDER BY q.prompt`);
    expect(links).toEqual([
      { prompt: "题 0", title: "HTTP 缓存" },
      { prompt: "题 1", title: "HTTP 缓存" },
    ]);
    const restoredIds = (await withUser(c, (tx) => tx`SELECT id FROM questions WHERE ${tx.owner()}`)).map((r) => r.id);
    expect(restoredIds.some((id) => parsed.questions.some((q: { id: string }) => q.id === id))).toBe(false);
    const [aState] = await withUser(a, (tx) => tx`SELECT rs.due_at FROM review_states rs JOIN questions q ON q.id = rs.question_id WHERE ${tx.owner("q")} AND q.prompt = '题 0'`);
    const [cState] = await withUser(c, (tx) => tx`SELECT rs.due_at FROM review_states rs JOIN questions q ON q.id = rs.question_id WHERE ${tx.owner("q")} AND q.prompt = '题 0'`);
    expect(cState.dueAt.getTime()).toBe(aState.dueAt.getTime());
    const [log] = await withUser(c, (tx) => tx`SELECT session_item_id FROM review_logs WHERE ${tx.owner()} LIMIT 1`);
    expect(log.sessionItemId).toBeNull();
    // The original account is untouched.
    expect(await count(a, "questions")).toBe(3);
  });

  it("round-trips question types, finished exams and the wrong-answer book", async () => {
    const a = await createUser("a");
    const single = await withUser(a, (tx) =>
      createQuestion(tx, a, {
        ...QUESTION,
        type: "single",
        prompt: "选择题",
        options: [
          { id: "a", md: "甲" },
          { id: "b", md: "乙" },
        ],
        answerKey: { correct: "b" },
      }),
    );
    await withUser(a, (tx) => createQuestion(tx, a, { ...QUESTION, prompt: "问答题" }));
    const { examId } = await withUser(a, (tx) => createExam(tx, a, examConfigSchema.parse({})));
    const view = (await withUser(a, (tx) => getExamView(tx, a, examId)))!;
    const [first, second] = view.items;
    await withUser(a, async (tx) => {
      await saveExamAnswer(tx, a, { examId, itemId: first.id, response: { kind: "single", choice: "a" } });
      await saveExamAnswer(tx, a, { examId, itemId: second.id, response: { kind: "text", text: "我的回答" } });
      await submitExam(tx, a, examId);
      await rateExamItem(tx, a, { examId, itemId: second.id, rating: "hard" });
    });
    // An exam still in progress is not part of a backup.
    await withUser(a, (tx) => createExam(tx, a, examConfigSchema.parse({})));
    const raw = await exportBackup(a);
    const parsed = JSON.parse(raw);
    expect(parsed.counts).toMatchObject({ questions: 2, exams: 1, exam_items: 2, wrong_book: 1 });
    expect(parsed.questions.find((q: { id: string }) => q.id === single.id)).toMatchObject({ type: "single", answer_key: { correct: "b" } });

    const c = await createUser("c");
    const res = await withUser(c, (tx) => commitRestore(tx, c, raw, randomUUID()));
    expect(res.counts).toMatchObject({ exams: 1, exam_items: 2, wrong_book: 1 });
    const [exam] = await withUser(c, (tx) => tx<{ id: string }[]>`SELECT id FROM exams WHERE ${tx.owner()}`);
    const restored = (await withUser(c, (tx) => getExamView(tx, c, exam.id)))!;
    expect(restored.status).toBe("submitted");
    if (restored.status !== "submitted") return;
    expect(restored.items.map((i) => [i.type, i.isCorrect, i.selfRating, i.response?.kind])).toEqual([
      ["single", false, null, "single"],
      ["essay", null, "hard", "text"],
    ]);
    expect(restored.items[0].options!.map((o) => o.md).sort()).toEqual(["乙", "甲"]);
    expect((await withUser(c, (tx) => listWrongBook(tx))).map((w) => w.prompt)).toEqual(["选择题"]);

    // Corrupt type data is rejected before anything is written.
    parsed.questions[0].answer_key = { correct: "zzz" };
    const d = await createUser("d");
    const preview = await withUser(d, (tx) => previewRestore(tx, JSON.stringify(parsed)));
    expect(preview.ok).toBe(false);
    expect(preview.errors.join("\n")).toMatch(/单选题数据无效/);
  });

  it("an exact restore refuses a non-empty account (merge is a separate, explicit mode)", async () => {
    const a = await createUser("a");
    await seedRichAccount(a);
    const raw = await exportBackup(a);
    await expect(withUser(a, (tx) => commitRestore(tx, a, raw, randomUUID()))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await count(a, "questions")).toBe(3);
  });

  it("blocks dangling references and duplicate ids before writing", async () => {
    const a = await createUser("a");
    await seedRichAccount(a);
    const backup = JSON.parse(await exportBackup(a));
    backup.review_logs[0].question_id = randomUUID();
    backup.questions.push({ ...backup.questions[0] });
    const c = await createUser("c");
    const preview = await withUser(c, (tx) => previewRestore(tx, JSON.stringify(backup)));
    expect(preview.ok).toBe(false);
    expect(preview.errors.join("\n")).toMatch(/题目 ID 重复/);
    expect(preview.errors.join("\n")).toMatch(/自评记录引用了不存在的对象/);
    await expect(withUser(c, (tx) => commitRestore(tx, c, JSON.stringify(backup), randomUUID()))).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await count(c, "questions")).toBe(0);
  });

  it("leaves no partial data when the database rejects a row mid-restore", async () => {
    const a = await createUser("a");
    await seedRichAccount(a);
    const backup = JSON.parse(await exportBackup(a));
    backup.review_logs[2].interval_seconds = 2 ** 40; // passes schema, overflows the integer column
    const c = await createUser("c");
    await expect(withUser(c, (tx) => commitRestore(tx, c, JSON.stringify(backup), randomUUID()))).rejects.toThrow();
    for (const t of ["topics", "tags", "questions", "knowledge_items", "review_logs", "import_jobs"]) expect(await count(c, t)).toBe(0);
  });

  it("ignores owner ids in the file: ownership is always the signed-in user", async () => {
    const a = await createUser("a");
    await seedRichAccount(a);
    const backup = JSON.parse(await exportBackup(a));
    backup.owner_id = a;
    backup.questions = backup.questions.map((q: object) => ({ ...q, owner_id: a }));
    const c = await createUser("c");
    await withUser(c, (tx) => commitRestore(tx, c, JSON.stringify(backup), randomUUID()));
    expect(await count(c, "questions")).toBe(3);
    expect(await count(a, "questions")).toBe(3);
  });
});
