import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { setJudgeForTesting, type ExecuteRequest } from "@/lib/judge";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion, listQuestions, setArchived, setQuestionStarred } from "@/features/questions/service";
import { parseQuestionFilters } from "@/features/questions/filters";
import { createKnowledge, listKnowledge } from "@/features/knowledge/service";
import { parseKnowledgeFilters } from "@/features/knowledge/filters";
import { buildPracticeQueue, createSession, deletePracticePreset, listPracticePresets, openSessionView, practicePoolSize, savePracticePreset } from "@/features/practice/service";
import { questionNotes, saveQuestionNote } from "@/features/questions/notes";
import { recordAttempt } from "@/features/wrongbook/service";
import { recordQuestionRating } from "@/features/review/service";
import { reviewForecast } from "@/features/insights/service";
import { runOnJudge } from "@/features/questions/coding-judge";
import { commitRestore, exportBackup, validateBackup } from "@/features/import-export/backup-service";
import { bulkTaxonomy, createTaxonomy, deleteTopic, deleteUnusedTaxonomy, getTaxonomyDetail, listTags, listTopics, mergeTopic, updateTaxonomy } from "@/features/taxonomy/service";
import { PRESETS_MAX } from "@/features/practice/practice-config";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => setJudgeForTesting(null));

const topic = (u: string, name: string, parentId: string | null = null) => withUser(u, (tx) => createTaxonomy(tx, u, "topic", { name, color: null, description: "", parentId }));

describe("nested topics", () => {
  it("filters by a topic include its subtopics everywhere", async () => {
    const u = await createUser();
    const fe = await topic(u, "前端");
    const react = await topic(u, "React", fe.id);
    const hooks = await topic(u, "Hooks", react.id);
    await topic(u, "后端");
    const qHooks = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "useEffect", topic: "Hooks" }));
    const qFe = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "CSS 盒模型", topic: "前端" }));
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "数据库索引", topic: "后端" }));
    await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "Hooks 规则", topic: "Hooks" }));

    const ids = async (topicId: string) => (await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ topic: topicId })))).items.map((i) => i.id).sort();
    expect(await ids(fe.id)).toEqual([qHooks.id, qFe.id].sort());
    expect(await ids(react.id)).toEqual([qHooks.id]);
    expect(await ids(hooks.id)).toEqual([qHooks.id]);
    const k = await withUser(u, (tx) => listKnowledge(tx, parseKnowledgeFilters({ topic: fe.id })));
    expect(k.items.map((i) => i.title)).toEqual(["Hooks 规则"]);
    expect((await withUser(u, (tx) => buildPracticeQueue(tx, { topicIds: [fe.id], size: 10, order: "random" }))).sort()).toEqual([qHooks.id, qFe.id].sort());

    const detail = (await withUser(u, (tx) => getTaxonomyDetail(tx, "topic", react.id)))!;
    expect(detail).toMatchObject({ questionCount: 1, knowledgeCount: 1, ancestors: [{ id: fe.id, name: "前端" }], children: [{ id: hooks.id, name: "Hooks", questionCount: 1 }] });
    const list = await withUser(u, (tx) => listTopics(tx));
    expect(list.find((t) => t.id === hooks.id)).toMatchObject({ parentId: react.id, questionCount: 1 });
  });

  it("rejects cycles and too deep trees; deleting or merging keeps subtopics", async () => {
    const u = await createUser();
    const a = await topic(u, "A");
    const b = await topic(u, "B", a.id);
    const c = await topic(u, "C", b.id);
    const d = await topic(u, "D", c.id);
    const set = (id: string, parentId: string | null, name: string) => withUser(u, (tx) => updateTaxonomy(tx, "topic", id, { name, color: null, description: "", parentId }));
    await expect(set(a.id, c.id, "A")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(set(a.id, a.id, "A")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(topic(u, "E", d.id)).rejects.toMatchObject({ code: "VALIDATION" });
    const other = await createUser("other");
    await expect(topic(other, "X", a.id)).rejects.toMatchObject({ code: "VALIDATION" });

    // Deleting B moves C up to A.
    await withUser(u, (tx) => deleteTopic(tx, b.id));
    const parentOf = async (id: string) => (await withUser(u, (tx) => listTopics(tx))).find((t) => t.id === id)?.parentId;
    expect(await parentOf(c.id)).toBe(a.id);
    // Merging A into its own grandchild D lifts D to A's place, then D takes A's children.
    await withUser(u, (tx) => mergeTopic(tx, u, a.id, d.id));
    expect(await parentOf(d.id)).toBeNull();
    expect(await parentOf(c.id)).toBe(d.id);
  });

  it("bulk recolours, moves, merges and deletes; cleans up only what nothing uses", async () => {
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, topic: "网络", tags: ["HTTP", "TCP"] }));
    const archived = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, topic: "旧专题", tags: ["归档用"] }));
    await withUser(u, (tx) => setArchived(tx, archived.id, true));
    const lonelyParent = await topic(u, "空父");
    await topic(u, "空子", lonelyParent.id);
    await withUser(u, (tx) => createTaxonomy(tx, u, "tag", { name: "错字标签", color: null, description: "" }));
    let tags = await withUser(u, (tx) => listTags(tx));
    expect(tags.filter((t) => t.unused).map((t) => t.name)).toEqual(["错字标签"]);
    const id = (name: string) => tags.find((t) => t.name === name)!.id;

    expect(await withUser(u, (tx) => bulkTaxonomy(tx, u, "tag", [id("HTTP"), id("TCP")], { op: "color", color: "blue" }))).toBe(2);
    expect(await withUser(u, (tx) => bulkTaxonomy(tx, u, "tag", [id("HTTP"), id("TCP"), id("错字标签")], { op: "merge", targetId: id("HTTP") }))).toBe(2);
    tags = await withUser(u, (tx) => listTags(tx));
    expect(tags.map((t) => t.name).sort()).toEqual(["HTTP", "归档用"]);
    expect(tags.find((t) => t.name === "HTTP")).toMatchObject({ color: "blue", questionCount: 1 });

    const topics = await withUser(u, (tx) => listTopics(tx));
    const net = topics.find((t) => t.name === "网络")!;
    await withUser(u, (tx) => bulkTaxonomy(tx, u, "topic", [net.id], { op: "parent", parentId: lonelyParent.id }));
    expect((await withUser(u, (tx) => listTopics(tx))).find((t) => t.id === net.id)!.parentId).toBe(lonelyParent.id);
    await expect(withUser(u, (tx) => bulkTaxonomy(tx, u, "topic", [lonelyParent.id], { op: "parent", parentId: net.id }))).rejects.toMatchObject({ code: "VALIDATION" });
    await withUser(u, (tx) => bulkTaxonomy(tx, u, "topic", [net.id], { op: "parent", parentId: null }));

    // 空子 then 空父 go; 旧专题 (an archived question uses it) and 网络 stay.
    expect(await withUser(u, (tx) => deleteUnusedTaxonomy(tx, "topic"))).toEqual(["空子", "空父"].sort());
    expect((await withUser(u, (tx) => listTopics(tx))).map((t) => t.name).sort()).toEqual(["旧专题", "网络"].sort());
    expect(await withUser(u, (tx) => deleteUnusedTaxonomy(tx, "tag"))).toEqual([]);
    await expect(withUser(await createUser("x"), (tx) => bulkTaxonomy(tx, u, "topic", [net.id], { op: "delete" }))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("backs up nesting and notes", async () => {
    const a = await createUser("a");
    const fe = await topic(a, "前端");
    await topic(a, "React", fe.id);
    const q = await withUser(a, (tx) => createQuestion(tx, a, { ...QUESTION, topic: "React" }));
    await withUser(a, (tx) => saveQuestionNote(tx, a, q.id, "记住依赖数组"));
    const raw = await exportBackup(a);
    expect(validateBackup(raw).errors).toEqual([]);
    const b = await createUser("b");
    await withUser(b, (tx) => commitRestore(tx, b, raw, randomUUID()));
    const topics = await withUser(b, (tx) => listTopics(tx));
    expect(topics.find((t) => t.name === "React")!.parentId).toBe(topics.find((t) => t.name === "前端")!.id);
    const [mine] = await withUser(b, (tx) => tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()}`);
    expect((await withUser(b, (tx) => questionNotes(tx, [mine.id]))).get(mine.id)?.bodyMd).toBe("记住依赖数组");
  });
});

describe("free practice filters and presets", () => {
  it("narrows by tag, difficulty, starred and the wrong-answer book", async () => {
    const u = await createUser();
    const easy = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "easy", difficulty: "easy", tags: ["A"] }));
    const hard = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "hard", difficulty: "hard", tags: ["B"] }));
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "medium", difficulty: "medium", tags: [] }));
    await withUser(u, (tx) => setQuestionStarred(tx, hard.id, true));
    await withUser(u, (tx) => recordAttempt(tx, u, easy.id, "wrong", "practice"));
    const tagA = (await withUser(u, (tx) => listTags(tx))).find((t) => t.name === "A")!.id;
    const pool = (f: Parameters<typeof practicePoolSize>[1]) => withUser(u, (tx) => practicePoolSize(tx, f));
    expect(await pool({})).toBe(3);
    expect(await pool({ tagIds: [tagA] })).toBe(1);
    expect(await pool({ difficulty: ["easy", "hard"] })).toBe(2);
    expect(await pool({ starred: true })).toBe(1);
    expect(await pool({ wrong: true })).toBe(1);
    expect(await pool({ wrong: true, starred: true })).toBe(0);
    expect(await withUser(u, (tx) => buildPracticeQueue(tx, { starred: true, size: 5, order: "weak" }))).toEqual([hard.id]);
  });

  it("saves named setups (same name replaces), up to the limit", async () => {
    const u = await createUser();
    const config = { count: 10, order: "weak" as const, types: ["single" as const] };
    await withUser(u, (tx) => savePracticePreset(tx, u, "睡前", config));
    const after = await withUser(u, (tx) => savePracticePreset(tx, u, "睡前", { ...config, count: 20 }));
    expect(after).toEqual([expect.objectContaining({ name: "睡前", config: expect.objectContaining({ count: 20 }) })]);
    for (let i = 1; i < PRESETS_MAX; i++) await withUser(u, (tx) => savePracticePreset(tx, u, `组合 ${i}`, config));
    await expect(withUser(u, (tx) => savePracticePreset(tx, u, "再来一个", config))).rejects.toMatchObject({ code: "VALIDATION" });
    const list = await withUser(u, (tx) => listPracticePresets(tx, u));
    expect(list).toHaveLength(PRESETS_MAX);
    expect(await withUser(u, (tx) => deletePracticePreset(tx, u, list[0].id))).toHaveLength(PRESETS_MAX - 1);
    expect(await withUser(await createUser("other"), (tx) => listPracticePresets(tx, tx.userId))).toEqual([]);
  });
});

describe("question notes", () => {
  it("saves, shows in practice, and removes an emptied note; private to the owner", async () => {
    const u = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, QUESTION));
    await withUser(u, (tx) => saveQuestionNote(tx, u, q.id, "第一版"));
    await withUser(u, (tx) => saveQuestionNote(tx, u, q.id, "第二版\r\n换行"));
    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], {}));
    const view = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    expect(view.items[0].note).toBe("第二版\n换行");
    const other = await createUser("other");
    await expect(withUser(other, (tx) => saveQuestionNote(tx, other, q.id, "x"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await withUser(u, (tx) => saveQuestionNote(tx, u, q.id, "   "));
    expect((await withUser(u, (tx) => questionNotes(tx, [q.id]))).size).toBe(0);
  });
});

describe("review forecast", () => {
  it("counts scheduled questions per local day, today including overdue ones", async () => {
    const u = await createUser();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: `q${i}` }))).id);
    await withUser(u, (tx) => setArchived(tx, ids[3], true));
    const day = 86400_000;
    const dues = [-2 * day, 3 * day, 3 * day + 60_000, 2 * day];
    for (const [i, offset] of dues.entries()) {
      await withUser(u, (tx) => recordQuestionRating(tx, u, { questionId: ids[i], rating: "good", requestId: randomUUID(), expectedStateVersion: 0, source: "practice" }));
      await withUser(u, (tx) => tx`UPDATE review_states SET due_at = ${new Date(tx.now.getTime() + offset)} WHERE ${tx.owner()} AND question_id = ${ids[i]}`);
    }
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "new" }));
    const f = await withUser(u, (tx) => reviewForecast(tx, "UTC", 5));
    expect(f.days).toHaveLength(30);
    expect(f.overdue).toBe(1);
    expect(f.days[0].questions).toBe(1);
    expect(f.days.reduce((n, d) => n + d.questions, 0)).toBe(3);
    expect(f.newRemaining).toBe(1);
  });
});

describe("custom checker on the judge service", () => {
  it("runs the answer, then the checker on each output; the checker's verdict decides", async () => {
    const u = await createUser();
    const data = questionInput.parse({
      type: "coding",
      prompt: "输出任意两个和为 n 的正整数。",
      answerKey: { language: "python", mode: "oi", comparison: "checker", checker: { language: "python", code: "checker" }, samples: [{ stdin: "4\n", expected: "1 3\n" }] },
      judgeCases: [{ stdin: "5\n", expected: "2 3\n" }, { stdin: "6\n", expected: "3 3\n" }],
    });
    const q = await withUser(u, (tx) => createQuestion(tx, u, data));
    const calls: ExecuteRequest[] = [];
    setJudgeForTesting({
      name: "test",
      available: true,
      run: async () => ({ status: "error", message: "checker questions must not use /run" }),
      execute: async (req) => {
        calls.push(req);
        if (req.code === "answer") return { status: "executed", results: req.task.cases.map((c) => (c.stdin === "6\n" ? { verdict: "TLE" as const } : { verdict: "OK" as const, stdout: c.stdin === "4\n" ? "2 2\n" : "1 1\n" })) };
        // The checker: accept when the two numbers add up to the input.
        return {
          status: "executed",
          results: req.task.cases.map((c) => {
            const { input, output } = JSON.parse(c.stdin) as { input: string; output: string };
            const [a, b] = output.split(/\s+/).map(Number);
            return { verdict: "OK" as const, stdout: a + b === Number(input) ? "AC\n" : "WA\n和不对\n" };
          }),
        };
      },
    });
    const [all] = await runOnJudge(u, q.id, "python", "answer", "all");
    expect(all).toMatchObject({ verdict: "WA", passed: 1, total: 3, message: "和不对" });
    // What each case printed comes back too (the timed-out one printed nothing).
    expect(all.cases).toEqual([{ verdict: "AC", output: "2 2\n" }, { verdict: "WA", output: "1 1\n", message: "和不对" }, { verdict: "TLE" }]);
    expect(calls.map((c) => c.code)).toEqual(["answer", "checker"]);
    // The checker sees each finished output, never the timed-out one.
    expect(calls[1].task.cases).toHaveLength(2);
    expect(calls[1].task.cpuSeconds).toBe(5);
    const [sample] = await runOnJudge(u, q.id, "python", "answer", "samples");
    expect(sample).toMatchObject({ verdict: "AC", passed: 1, total: 1 });
  });

  it("requires checker code when the checker comparison is chosen", () => {
    expect(questionInput.safeParse({ type: "coding", prompt: "p", answerKey: { language: "python", comparison: "checker" } }).success).toBe(false);
  });
});
