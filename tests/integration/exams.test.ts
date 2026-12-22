import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Response } from "@/lib/question-types";
import { withUser } from "@/lib/db";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion } from "@/features/questions/service";
import { createKnowledge } from "@/features/knowledge/service";
import { answerItem, buildDailyQueue, buildPracticeQueue, createSession, endOpenSession, openSessionView } from "@/features/practice/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { createExam, examPool, getExamView, listExams, rateExamItem, saveExamAnswer, submitExam } from "@/features/exams/service";
import { accuracyByType } from "@/features/insights/service";
import { listWrongBook, recordAttempt, wrongBookCount } from "@/features/wrongbook/service";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const OPTS = [
  { id: "a", md: "`200`" },
  { id: "b", md: "`304`" },
  { id: "c", md: "`404`" },
  { id: "d", md: "`500`" },
];

async function seed(owner: string, extra: Partial<typeof QUESTION> = {}) {
  const make = (input: Record<string, unknown>) => withUser(owner, (tx) => createQuestion(tx, owner, questionInput.parse({ ...INPUT, ...extra, ...input })));
  const single = await make({ type: "single", prompt: "协商缓存命中返回？", options: OPTS, answerKey: { correct: "b" }, answerMd: "" });
  const multiple = await make({ type: "multiple", prompt: "哪些是 2xx/3xx？", options: OPTS, answerKey: { correct: ["a", "b"] }, answerMd: "" });
  const judge = await make({ type: "judge", prompt: "ETag 属于强缓存。", answerKey: { correct: false }, answerMd: "" });
  const blank = await make({ type: "blank", prompt: "强缓存字段：___ 与 ___", answerKey: { blanks: [["Cache-Control"], ["Expires"]], ordered: false }, answerMd: "" });
  const essay = await make({ type: "essay", prompt: "解释协商缓存" });
  return { single: single.id, multiple: multiple.id, judge: judge.id, blank: blank.id, essay: essay.id };
}

/** QUESTION as submitted by the form (validated through questionInput). */
const INPUT = { ...QUESTION, sourceUrl: "", sourceNote: "", externalId: "" };

const config = (c: Record<string, unknown> = {}) => examConfigSchema.parse({ durationMinutes: 30, ...c });

describe("question types", () => {
  it("validates type data and fills a default explanation for objective questions", async () => {
    expect(questionInput.safeParse({ ...INPUT, type: "single", options: OPTS, answerKey: { correct: "z" } }).success).toBe(false);
    expect(questionInput.safeParse({ ...INPUT, type: "multiple", options: OPTS.slice(0, 1), answerKey: { correct: ["a"] } }).success).toBe(false);
    const ok = questionInput.parse({ ...INPUT, type: "single", options: OPTS, answerKey: { correct: "b" }, answerMd: "" });
    expect(ok.answerMd).toBe("正确答案：B");
  });

  it("grades practice answers on the server and records wrong answers once", async () => {
    const u = await createUser();
    const ids = await seed(u);
    const queue = await withUser(u, (tx) => buildDailyQueue(tx, u, 10, ["single", "blank"]));
    expect(queue.sort()).toEqual([ids.single, ids.blank].sort());
    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "daily", queue, {}));
    const v = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    const single = v.items.find((i) => i.type === "single")!;
    expect(single.options!.map((o) => o.id).sort()).toEqual(["a", "b", "c", "d"]);
    const wrong = await withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: single.id, response: { kind: "single", choice: "a" } }));
    expect(wrong).toMatchObject({ correct: false, score: 0, suggested: "again", replayed: false });
    // A second answer cannot overwrite the first.
    const again = await withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: single.id, response: { kind: "single", choice: "b" } }));
    expect(again).toMatchObject({ correct: false, replayed: true });
    const blank = v.items.find((i) => i.type === "blank")!;
    const right = await withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: blank.id, response: { kind: "blank", blanks: ["expires", " cache-control "] } }));
    expect(right).toMatchObject({ correct: true, score: 1, suggested: "good" });
    const book = await withUser(u, (tx) => listWrongBook(tx));
    expect(book.map((b) => b.questionId)).toEqual([ids.single]);
    expect(book[0]).toMatchObject({ wrongCount: 1, lastSource: "practice" });
  });

  it("rates objective answers by their grade when submitted, idempotently, without self-rating", async () => {
    const u = await createUser();
    const ids = await seed(u);
    const queue = await withUser(u, (tx) => buildDailyQueue(tx, u, 10, ["single", "multiple", "blank"]));
    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "daily", queue, {}));
    const v = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    const item = (type: string) => v.items.find((i) => i.type === type)!;
    const submit = (type: string, response: Response, requestId = randomUUID()) =>
      withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: item(type).id, response, rate: { requestId, expectedStateVersion: 0 } }));
    const rid = randomUUID();
    const right = await submit("single", { kind: "single", choice: "b" }, rid);
    expect(right).toMatchObject({ correct: true, rated: { rating: "good", stateVersion: 1, replayed: false } });
    // A retried request returns the rating it recorded; a new request id records nothing more.
    expect(await submit("single", { kind: "single", choice: "b" }, rid)).toMatchObject({ replayed: true, rated: { rating: "good", replayed: true } });
    expect(await submit("single", { kind: "single", choice: "a" })).toMatchObject({ correct: true, replayed: true, rated: null });
    // Half right → 模糊; wrong → 不会.
    expect(await submit("blank", { kind: "blank", blanks: ["expires", "nope"] })).toMatchObject({ score: 0.5, rated: { rating: "hard" } });
    expect(await submit("multiple", { kind: "multiple", choices: ["c"] })).toMatchObject({ correct: false, rated: { rating: "again", sessionCompleted: true } });
    const logs = await withUser(u, (tx) => tx<{ questionId: string; rating: string }[]>`SELECT question_id, rating FROM review_logs WHERE ${tx.owner()}`);
    expect(logs.map((l) => `${l.questionId}:${l.rating}`).sort()).toEqual([`${ids.single}:good`, `${ids.blank}:hard`, `${ids.multiple}:again`].sort());
    const after = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    expect(after.status).toBe("completed");
    expect(after.items.map((i) => i.status)).toEqual(["rated", "rated", "rated"]);
  });

  it("keeps fixed option orders and reports the authored order next to the shuffled one", async () => {
    const u = await createUser();
    const opts = Array.from({ length: 6 }, (_, i) => ({ id: String.fromCharCode(97 + i), md: `选项 ${i}` }));
    const make = (input: Record<string, unknown>) => withUser(u, (tx) => createQuestion(tx, u, questionInput.parse({ ...INPUT, ...input })));
    const fixed = await make({ type: "single", prompt: "固定", options: opts, answerKey: { correct: "b", fixedOrder: true }, answerMd: "" });
    const above = await make({ type: "single", prompt: "以上", options: [...opts.slice(0, 5), { id: "f", md: "以上都对" }], answerKey: { correct: "f" }, answerMd: "" });
    const free = await make({ type: "multiple", prompt: "打乱", options: opts, answerKey: { correct: ["a"] }, answerMd: "" });
    const authored = opts.map((o) => o.id);
    // Some session seed shuffles the free question; the others never move.
    for (let attempt = 0; attempt < 5; attempt++) {
      const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [fixed.id, above.id, free.id], {}));
      const v = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
      const by = (id: string) => v.items.find((i) => i.questionId === id)!;
      expect(by(fixed.id).options!.map((o) => o.id)).toEqual(authored);
      expect(by(above.id).options!.map((o) => o.id)).toEqual(authored);
      expect(by(free.id).authoredOrder).toEqual(authored);
      await withUser(u, (tx) => endOpenSession(tx));
      if (by(free.id).options!.map((o) => o.id).join() !== authored.join()) return;
    }
    throw new Error("the free question was never shuffled");
  });

  it("free practice draws any active question of the chosen types and topic, up to 50", async () => {
    const u = await createUser();
    const ids = await seed(u);
    await withUser(u, (tx) => createQuestion(tx, u, questionInput.parse({ ...INPUT, prompt: "别的专题", topic: "操作系统" })));
    const all = await withUser(u, (tx) => buildPracticeQueue(tx, { size: 50, order: "weak" }));
    expect(all).toHaveLength(6);
    const objective = await withUser(u, (tx) => buildPracticeQueue(tx, { types: ["single", "judge"], size: 50, order: "random" }));
    expect(objective.sort()).toEqual([ids.single, ids.judge].sort());
    const [topic] = await withUser(u, (tx) => tx<{ id: string }[]>`SELECT id FROM topics WHERE ${tx.owner()} AND name = '操作系统'`);
    expect(await withUser(u, (tx) => buildPracticeQueue(tx, { topicIds: [topic.id], size: 10, order: "weak" }))).toHaveLength(1);
    expect(await withUser(u, (tx) => buildPracticeQueue(tx, { size: 2, order: "weak" }))).toHaveLength(2);
  });

  it("resolves a wrong-book entry after two correct answers in a row", async () => {
    const u = await createUser();
    const { single } = await seed(u);
    await withUser(u, async (tx) => {
      await recordAttempt(tx, u, single, "wrong", "practice");
      await recordAttempt(tx, u, single, "right", "practice");
      await recordAttempt(tx, u, single, "wrong", "exam");
      await recordAttempt(tx, u, single, "right", "exam");
    });
    expect(await withUser(u, (tx) => wrongBookCount(tx))).toBe(1);
    await withUser(u, (tx) => recordAttempt(tx, u, single, "right", "exam"));
    expect(await withUser(u, (tx) => wrongBookCount(tx))).toBe(0);
    const [resolved] = await withUser(u, (tx) => listWrongBook(tx, { resolved: true }));
    expect(resolved).toMatchObject({ wrongCount: 2, lastSource: "exam" });
  });
});

describe("exams", () => {
  it("draws by type and knowledge, hides answer keys until submission, then grades", async () => {
    const u = await createUser();
    const ids = await seed(u);
    const k = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, questionIds: [ids.single, ids.judge, ids.essay] }));
    const pool = await withUser(u, (tx) => examPool(tx, config({ knowledge: [k.id] })));
    expect(pool).toMatchObject({ single: 1, judge: 1, essay: 1, multiple: 0, blank: 0 });

    const { examId, count } = await withUser(u, (tx) => createExam(tx, u, config({ knowledge: [k.id], types: ["single", "judge", "essay"] })));
    expect(count).toBe(3);
    const active = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    expect(active.status).toBe("active");
    // Paper order: choice before judge before essay; no answers or explanations on the wire.
    expect(active.items.map((i) => i.type)).toEqual(["single", "judge", "essay"]);
    const wire = JSON.stringify(active);
    expect(wire).not.toContain("answerKey");
    expect(wire).not.toContain("正确答案");
    expect(active.deadlineAt!.getTime() - active.startedAt.getTime()).toBe(30 * 60_000);

    const [single, judge, essay] = active.items;
    await withUser(u, async (tx) => {
      await saveExamAnswer(tx, u, { examId, itemId: single.id, response: { kind: "single", choice: "b" } });
      await saveExamAnswer(tx, u, { examId, itemId: judge.id, response: { kind: "judge", value: true }, flagged: true });
      await saveExamAnswer(tx, u, { examId, itemId: essay.id, response: { kind: "text", text: "比较 ETag" } });
    });
    // Answers are not graded before submission.
    const [{ n: graded }] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM exam_items WHERE ${tx.owner()} AND is_correct IS NOT NULL`);
    expect(graded).toBe(0);

    expect(await withUser(u, (tx) => submitExam(tx, u, examId))).toEqual({ autoSubmitted: false });
    const done = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    expect(done.status).toBe("submitted");
    if (done.status !== "submitted") return;
    expect(done.items.map((i) => [i.type, i.isCorrect, i.score])).toEqual([
      ["single", true, 1],
      ["judge", false, 0],
      ["essay", null, null],
    ]);
    expect(done.items[1].flagged).toBe(true);
    expect(done.items[0].knowledge.map((x) => x.id)).toEqual([k.id]);
    expect((await withUser(u, (tx) => listWrongBook(tx))).map((w) => w.questionId)).toEqual([ids.judge]);

    // Self-rating of the open question counts toward the score and the wrong-answer book.
    await withUser(u, (tx) => rateExamItem(tx, u, { examId, itemId: essay.id, rating: "again" }));
    const [summary] = await withUser(u, (tx) => listExams(tx));
    expect(summary).toMatchObject({ status: "submitted", total: 3, answered: 3, scored: 3, scoreSum: 1 });
    expect(await withUser(u, (tx) => wrongBookCount(tx))).toBe(2);
    await expect(withUser(u, (tx) => rateExamItem(tx, u, { examId, itemId: single.id, rating: "good" }))).rejects.toThrow();
    await expect(withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: judge.id, response: { kind: "judge", value: false } }))).rejects.toThrow("交卷");
  });

  it("does not put unanswered questions into the wrong-answer book (a blank exam says nothing)", async () => {
    const u = await createUser();
    const ids = await seed(u);
    // A question already in the book keeps its streak when it is left blank in an exam.
    await withUser(u, async (tx) => {
      await recordAttempt(tx, u, ids.judge, "wrong", "practice");
      await recordAttempt(tx, u, ids.judge, "right", "practice");
    });
    const { examId } = await withUser(u, (tx) => createExam(tx, u, config({ types: ["single", "judge", "essay"] })));
    const v = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: v.items[0].id, response: { kind: "single", choice: "a" } }));
    await withUser(u, (tx) => submitExam(tx, u, examId));
    const done = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    if (done.status !== "submitted") throw new Error("not submitted");
    // Blank answers still score as wrong.
    expect(done.items.map((i) => i.isCorrect)).toEqual([false, false, false]);
    const book = await withUser(u, (tx) => listWrongBook(tx));
    expect(book.map((b) => b.questionId).sort()).toEqual([ids.single, ids.judge].sort());
    expect(book.find((b) => b.questionId === ids.judge)).toMatchObject({ correctStreak: 1, wrongCount: 1 });
    expect(done.title).toMatch(/^综合测验 · \d+ 道$/);
  });

  it("shuffles choice options per exam and keeps the order stable", async () => {
    const u = await createUser();
    await seed(u);
    const orders = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const { examId } = await withUser(u, (tx) => createExam(tx, u, config({ types: ["single"] })));
      const a = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
      const b = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
      const order = a.items[0].options!.map((o) => o.id).join("");
      expect(b.items[0].options!.map((o) => o.id).join("")).toBe(order);
      orders.add(order);
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it("enforces the deadline on the server and auto-submits expired exams", async () => {
    const u = await createUser();
    await seed(u);
    const { examId } = await withUser(u, (tx) => createExam(tx, u, config({ types: ["single", "essay"], durationMinutes: 5 })));
    const v = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: v.items[0].id, response: { kind: "single", choice: "b" } }));
    await withUser(u, (tx) => tx`UPDATE exams SET deadline_at = ${new Date(tx.now.getTime() - 60_000)} WHERE ${tx.owner()} AND id = ${examId}`);
    await expect(
      withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: v.items[1].id, response: { kind: "text", text: "late" } })),
    ).rejects.toThrow("时间已到");
    const done = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    expect(done).toMatchObject({ status: "submitted", autoSubmitted: true });
    if (done.status !== "submitted") return;
    // The unanswered open question counts as wrong; the saved answer was graded.
    expect(done.items.map((i) => [i.type, i.isCorrect])).toEqual([
      ["single", true],
      ["essay", false],
    ]);
  });

  it("draws only from the wrong-answer book when asked, and keeps exams private", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const ids = await seed(u);
    await expect(withUser(u, (tx) => createExam(tx, u, config({ source: "wrong" })))).rejects.toThrow("没有符合条件");
    await withUser(u, (tx) => recordAttempt(tx, u, ids.blank, "wrong", "practice"));
    const { examId, count } = await withUser(u, (tx) => createExam(tx, u, config({ source: "wrong", durationMinutes: null })));
    expect(count).toBe(1);
    const v = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    expect(v.deadlineAt).toBeNull();
    expect(v.items[0]).toMatchObject({ questionId: ids.blank, blankCount: 2 });
    expect(await withUser(other, (tx) => getExamView(tx, other, examId))).toBeNull();
    await expect(withUser(other, (tx) => submitExam(tx, other, examId))).rejects.toThrow("不存在");
  });
});

describe("accuracy by type", () => {
  it("counts automatically graded types only, not an open question left blank in an exam", async () => {
    const u = await createUser();
    await seed(u);
    const { examId } = await withUser(u, (tx) => createExam(tx, u, config({ types: ["single", "essay"] })));
    await withUser(u, (tx) => submitExam(tx, u, examId));
    expect(await withUser(u, (tx) => accuracyByType(tx))).toEqual([{ type: "single", answered: 1, accuracy: 0 }]);
  });
});
