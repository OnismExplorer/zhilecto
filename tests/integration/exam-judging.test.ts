import { afterEach, describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { setJudgeForTesting, type ExecuteResult } from "@/lib/judge";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion } from "@/features/questions/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { forJudge, judgeExam } from "@/features/exams/judging";
import { beginJudging, codingAnswers, createExam, deleteExam, endJudging, getExamView, JUDGING_LOST_MS, listExams, rateExamItem, saveExamAnswer, saveJudging, submitExam, watchJudging } from "@/features/exams/service";
import { listNotifications } from "@/features/notifications/service";
import { reminderSummary } from "@/features/engagement/reminders";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => setJudgeForTesting(null));

/** A judge service that adds two numbers for every program but "wrong" and "broken"; `gate` holds it. */
function judge({ available = true, gate }: { available?: boolean; gate?: () => Promise<void> } = {}) {
  const codes: string[] = [];
  setJudgeForTesting({
    name: "test",
    available,
    run: async () => ({ status: "unavailable" }),
    execute: async (req): Promise<ExecuteResult> => {
      codes.push(req.code);
      await gate?.();
      if (req.code === "broken") return { status: "unavailable" };
      return { status: "executed", results: req.task.cases.map((c) => ({ verdict: "OK" as const, stdout: req.code === "wrong" ? "0" : String(c.stdin.split(" ").reduce((a, b) => a + Number(b), 0)) })) };
    },
  });
  return codes;
}

/** An exam of coding questions with these answers, handed in and marked as being judged. */
async function handIn(...codes: string[]) {
  const u = await createUser();
  for (const [i] of codes.entries()) {
    await withUser(u, (tx) => createQuestion(tx, u, questionInput.parse({ ...QUESTION, sourceUrl: "", sourceNote: "", externalId: "", type: "coding", title: `求和 ${i}`, prompt: `求和 ${i}`, answerKey: { language: "python", mode: "oi", samples: [{ stdin: "1 1", expected: "2" }] }, judgeCases: [{ stdin: "2 3", expected: "5" }] })));
  }
  const { examId } = await withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ title: "期末", types: ["coding"] })));
  const exam = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
  for (const [i, item] of exam.items.entries()) {
    if (codes[i]) await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: item.id, response: { kind: "code", code: codes[i], language: "python" } }));
  }
  const waiting = await withUser(u, async (tx) => {
    await submitExam(tx, u, examId);
    const n = forJudge(await codingAnswers(tx, examId)).length;
    if (n) await beginJudging(tx, examId, n);
    return n;
  });
  const view = async () => {
    const e = await withUser(u, (tx) => getExamView(tx, u, examId));
    if (e?.status !== "submitted") throw new Error("not submitted");
    return e;
  };
  const inbox = async () => (await withUser(u, (tx) => listNotifications(tx))).rows;
  return { u, examId, waiting, view, inbox };
}

describe("judging an exam after it was handed in", () => {
  it("closes the exam at once, then fills in the grades and tells who is not watching", async () => {
    const codes = judge();
    const { u, examId, waiting, view, inbox } = await handIn("right", "wrong", "");
    expect(waiting).toBe(2);
    const before = await view();
    expect(before).toMatchObject({ status: "submitted", judging: { answer: 1, answers: 2, stopped: false } });
    expect(before.items.map((i) => i.score)).toEqual([null, null, 0]);
    // It is closed: an answer cannot be changed while the judge is at work.
    await expect(withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: before.items[1].id, response: { kind: "code", code: "right", language: "python" } }))).rejects.toMatchObject({ code: "CONFLICT", extra: { reason: "EXAM_CLOSED" } });
    expect((await withUser(u, (tx) => listExams(tx)))[0].judging).toMatchObject({ answers: 2 });

    await judgeExam(u, examId, { notifyAfterMs: 0 });
    const after = await view();
    expect(after.judging).toBeNull();
    expect(after.items.map((i) => i.score)).toEqual([1, 0, 0]);
    expect(after.items[1].judgeResult).toMatchObject({ verdict: "WA", passed: 0, total: 2, by: "server" });
    expect([...codes].sort()).toEqual(["right", "wrong"]);
    const [n, ...more] = await inbox();
    expect(more).toEqual([]);
    expect(n).toMatchObject({ kind: "exam", title: "「期末」的编程题判完了", body: "2 道编程题答对 1 道，目前得分 33 / 100。", href: `/exams/${examId}` });
    // What a push right after it says.
    expect(await withUser(u, (tx) => reminderSummary(tx, u))).toEqual({ title: n.title, body: n.body, url: n.href });
  });

  it("does not notify someone who is watching, or of what took a moment", async () => {
    let seen: unknown;
    const run = { u: "", examId: "" };
    judge({ gate: async () => void (seen = await withUser(run.u, (tx) => watchJudging(tx, run.examId))) });
    const watched = await handIn("right");
    Object.assign(run, watched);
    await judgeExam(watched.u, watched.examId, { notifyAfterMs: 0 });
    expect(seen).toMatchObject({ answer: 1, answers: 1, stopped: false });
    expect(await watched.inbox()).toEqual([]);

    judge();
    const quick = await handIn("right");
    await judgeExam(quick.u, quick.examId);
    expect(await quick.inbox()).toEqual([]);
  });

  it("leaves an answer the judge cannot grade for a self-rating, and keeps one given meanwhile", async () => {
    judge();
    const { u, examId, view, inbox } = await handIn("broken", "right");
    const rated = (await view()).items[1].id;
    await withUser(u, (tx) => rateExamItem(tx, u, { examId, itemId: rated, rating: "hard" }));
    await judgeExam(u, examId, { notifyAfterMs: 0 });
    expect((await view()).items.map((i) => [i.score, i.isCorrect, i.selfRating])).toEqual([[null, null, null], [0.5, null, "hard"]]);
    expect((await inbox())[0].body).toBe("1 道没能自动评测，需要自评，目前得分 50 / 100。");
    // The judge works again: only what still waits is judged.
    const again = judge();
    expect(forJudge(await withUser(u, (tx) => codingAnswers(tx, examId))).map((a) => a.response)).toMatchObject([{ code: "broken" }]);
    expect(await withUser(u, (tx) => beginJudging(tx, examId, 1))).toBe(true);
    await judgeExam(u, examId);
    expect(again).toEqual(["broken"]);
  });

  it("can be started again once it gave no sign of life, never twice at a time", async () => {
    judge();
    const { u, examId, view } = await handIn("right");
    expect(await withUser(u, (tx) => beginJudging(tx, examId, 1))).toBe(false);
    // Its last sign of life was too long ago (the site was restarted).
    await withUser(u, (tx) => tx`UPDATE exams SET judging = ${tx.json({ done: 1, total: 2, answer: 1, answers: 1, at: new Date(tx.now.getTime() - JUDGING_LOST_MS - 1000).toISOString() })} WHERE ${tx.owner()} AND id = ${examId}`);
    expect((await view()).judging).toMatchObject({ done: 1, stopped: true });
    expect(await withUser(u, (tx) => watchJudging(tx, examId))).toMatchObject({ stopped: true });
    expect(await withUser(u, (tx) => beginJudging(tx, examId, 1))).toBe(true);
    expect((await view()).judging).toMatchObject({ stopped: false });
    await judgeExam(u, examId);
    expect(await view()).toMatchObject({ judging: null, items: [{ score: 1 }] });
  });

  it("copes with an exam deleted meanwhile, and stays with its owner", async () => {
    const run = { u: "", examId: "" };
    judge({ gate: () => withUser(run.u, (tx) => deleteExam(tx, run.examId)) });
    const { u, examId, inbox } = await handIn("right");
    Object.assign(run, { u, examId });
    await judgeExam(u, examId, { notifyAfterMs: 0 });
    expect(await inbox()).toEqual([]);
    expect(await withUser(u, (tx) => endJudging(tx, examId))).toBeNull();

    judge();
    const other = await handIn("right");
    expect(await withUser(u, (tx) => watchJudging(tx, other.examId))).toBeNull();
    expect(await withUser(u, (tx) => saveJudging(tx, other.examId, { done: 1, total: 1, answer: 1, answers: 1 }))).toBe(false);
    await expect(withUser(u, (tx) => beginJudging(tx, other.examId, 1))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("marks nothing when no judge service is there", async () => {
    judge({ available: false });
    const { waiting, view } = await handIn("right");
    expect(waiting).toBe(0);
    expect((await view()).judging).toBeNull();
  });
});
