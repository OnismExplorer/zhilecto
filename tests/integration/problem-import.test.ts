import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { findProblemDuplicates, importProblem, problemImportInput } from "@/features/import-export/problem-service";
import { createKnowledge } from "@/features/knowledge/service";
import { getEditableQuestion } from "@/features/questions/service";
import { listRevisions } from "@/features/revisions/service";
import { createUser, KNOWLEDGE, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64").toString("base64");
const question = (extra: Record<string, unknown> = {}) => ({
  type: "coding", title: "A+B", prompt: "两数之和 ![图](file://pic.png)", answerMd: "```cpp\nint main() {}\n```", difficulty: "easy", topic: "", tags: ["入门"], sourceUrl: "", sourceNote: "导入", externalId: "hydro:P1000",
  judgeCases: [{ stdin: "3 4\n", expected: "7\n" }],
  answerKey: { language: "cpp", starter: "", starterMd: "", mode: "acm", timeLimitMs: 1000, memoryLimitMb: 256, comparison: "tokens", samples: [{ stdin: "1 2\n", expected: "3\n" }] }, ...extra,
});
const input = (extra: Record<string, unknown> = {}, q: Record<string, unknown> = {}) => problemImportInput.parse({ requestId: randomUUID(), fileName: "p.zip", decision: "skip", images: [{ target: "file://pic.png", name: "pic.png", data: PNG }], question: question(q), ...extra });
const run = (u: string, i: ReturnType<typeof input>) => withUser(u, (tx) => importProblem(tx, u, i));
const load = (u: string, id: string) => withUser(u, (tx) => getEditableQuestion(tx, id));

describe("importing a problem of a package", () => {
  it("creates the question with its tests and images; a retry returns the first result", async () => {
    const u = await createUser();
    const first = input();
    const res = await run(u, first);
    expect(res).toMatchObject({ outcome: "created", images: 1, unreadableImages: 0, replayed: false });
    expect(await run(u, first)).toMatchObject({ id: res.id, outcome: "created", replayed: true });
    const q = (await load(u, res.id))!;
    expect(q).toMatchObject({ title: "A+B", type: "coding", externalId: "hydro:P1000", difficulty: "easy", judgeCases: [{ stdin: "3 4\n", expected: "7\n" }] });
    expect(q.prompt).toMatch(/^两数之和 !\[图\]\(\/api\/attachments\/[0-9a-f-]{36}\)$/);
    expect(q.tags.map((t) => t.name)).toEqual(["入门"]);
  });

  it("finds the problem again by its number, or by the title of a coding question, for its owner only", async () => {
    const u = await createUser(), other = await createUser();
    const { id } = await run(u, input());
    const wanted = [{ externalId: "hydro:P1000", title: "改过名" }, { externalId: null, title: "A+B" }, { externalId: "hydro:P9", title: "别的" }];
    expect(await withUser(u, (tx) => findProblemDuplicates(tx, wanted))).toEqual([{ id, title: "A+B", by: "external_id" }, { id, title: "A+B", by: "title" }, null]);
    expect(await withUser(other, (tx) => findProblemDuplicates(tx, wanted))).toEqual([null, null, null]);
  });

  it("skips, updates or keeps both, and an update leaves the learner's own notes and links", async () => {
    const u = await createUser();
    const { id } = await run(u, input());
    expect(await run(u, input())).toMatchObject({ id, outcome: "skipped", images: 0 });
    const k = await withUser(u, (tx) => createKnowledge(tx, u, KNOWLEDGE));
    await withUser(u, async (tx) => {
      await tx`UPDATE questions SET personal_answer_md = '我的笔记', pitfalls_md = '小心溢出' WHERE ${tx.owner()} AND id = ${id}`;
      await tx`INSERT INTO question_knowledge (owner_id, question_id, knowledge_id) VALUES (${u}, ${id}, ${k.id})`;
    });
    expect(await run(u, input({ decision: "overwrite" }, { prompt: "新题面", tags: ["数学", "入门"], topic: "模拟", judgeCases: [] }))).toMatchObject({ id, outcome: "overwritten" });
    const q = (await load(u, id))!;
    expect(q).toMatchObject({ prompt: "新题面", personalAnswerMd: "我的笔记", pitfallsMd: "小心溢出", topicName: "模拟", judgeCases: [] });
    expect(q.tags.map((t) => t.name).sort()).toEqual(["入门", "数学"].sort());
    expect(q.knowledge.map((x) => x.id)).toEqual([k.id]);
    expect(await withUser(u, (tx) => listRevisions(tx, "question", id))).toHaveLength(1);

    const both = await run(u, input({ decision: "keep_both" }));
    expect(both).toMatchObject({ outcome: "created" });
    expect((await load(u, both.id))!.externalId).toBeNull();
  });

  it("goes on without an image it cannot read, and refuses what is no coding question", async () => {
    const u = await createUser();
    expect(await run(u, input({ images: [{ target: "file://pic.png", name: "pic.png", data: Buffer.from("no image at all").toString("base64") }] }))).toMatchObject({ outcome: "created", images: 0, unreadableImages: 1 });
    await expect(run(u, input({}, { type: "essay", externalId: "", answerKey: null, answerMd: "x" }))).rejects.toThrow("只能导入编程题");
    await expect(run(u, input({}, { externalId: "hydro:big", judgeCases: Array.from({ length: 1001 }, () => ({ stdin: "", expected: "" })) }))).rejects.toThrow();
  });
});
