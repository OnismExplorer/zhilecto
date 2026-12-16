import { afterEach, describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { setJudgeForTesting, judgeCode, getJudge, type Judge } from "@/lib/judge";
import { createQuestion } from "@/features/questions/service";
import { answerItem, createSession, openSessionView } from "@/features/practice/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { codingAnswers, createExam, getExamView, saveExamAnswer, submitExam } from "@/features/exams/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => setJudgeForTesting(null));

/** Passes every case when the code contains "return", otherwise half of them. */
const fakeJudge: Judge = {
  name: "fake",
  available: true,
  run: async ({ code }) => ({ status: "judged", passed: code.includes("return") ? 4 : 2, total: 4 }),
};

describe("coding judge extension point", () => {
  it("is off by default: coding answers stay self-assessed", async () => {
    expect(getJudge().available).toBe(false);
    expect(await judgeCode({ questionId: "x", language: "javascript", code: "return 1" })).toBeNull();
  });

  it("grades coding answers in practice and exams when a judge is plugged in", async () => {
    setJudgeForTesting(fakeJudge);
    const u = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, type: "coding", answerKey: { language: "javascript", starter: "" } }));
    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], {}));
    const [item] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    const judged = await judgeCode({ questionId: q.id, language: "javascript", code: "x" });
    expect(judged).toEqual({ correct: false, score: 0.5 });
    const res = await withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: item.id, response: { kind: "code", code: "x" }, judged }));
    expect(res).toMatchObject({ correct: false, score: 0.5, suggested: "hard" });

    const { examId } = await withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ types: ["coding"] })));
    const v = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: v.items[0].id, response: { kind: "code", code: "return 42" } }));
    const map = new Map<string, { correct: boolean; score: number }>();
    for (const a of await withUser(u, (tx) => codingAnswers(tx, examId))) {
      if (a.response?.kind === "code") map.set(a.id, (await judgeCode({ questionId: a.questionId, language: "javascript", code: a.response.code }))!);
    }
    await withUser(u, (tx) => submitExam(tx, u, examId, false, map));
    const done = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    if (done.status !== "submitted") throw new Error("not submitted");
    expect(done.items[0]).toMatchObject({ isCorrect: true, score: 1 });
  });
});
