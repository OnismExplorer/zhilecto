import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import type { Verdict } from "@/lib/coding-task";
import { createExam, saveExamAnswer, submitExam } from "@/features/exams/service";
import { examConfigSchema } from "@/features/exams/schemas";
import { codingQuestions, judgedSubmissions, questionSubmissions, submissionCounts } from "@/features/insights/coding-service";
import { codingStats } from "@/features/insights/coding-stats";
import { submitCode } from "@/features/practice/coding";
import { createSession, openSessionView } from "@/features/practice/service";
import { createQuestion } from "@/features/questions/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const CODING = { ...QUESTION, type: "coding" as const, title: "求和", tags: ["数学"], answerKey: { language: "python" as const, starter: "", samples: [{ stdin: "1 2", expected: "3" }] }, judgeCases: [{ stdin: "3 4", expected: "7" }] };

async function practise(u: string, questionId: string) {
  const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [questionId], {}));
  const [item] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
  return (verdict: Verdict, spentMs?: number, language = "python") =>
    withUser(u, (tx) =>
      submitCode(tx, u, { sessionId, itemId: item.id, language, code: `# ${verdict}`, result: { verdict, passed: verdict === "AC" ? 1 : 0, total: 1 }, judgedBy: "browser", viewedAnswer: false, requestId: randomUUID(), expectedStateVersion: item.stateVersion, spentMs }),
    );
}

describe("coding statistics", () => {
  it("adds up the time of the attempts, and counts practice and exam answers of the account only", async () => {
    const u = await createUser(), other = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, CODING));
    const submit = await practise(u, q.id);
    expect((await submit("WA", 1000)).submission.spentMs).toBe(1000);
    expect((await submit("TLE", 500.6)).submission.spentMs).toBe(1501);
    expect((await submit("AC", 2000)).submission.spentMs).toBe(3501);
    expect((await submit("AC")).submission.spentMs).toBeNull();

    // An exam answer the judge went over counts too, in the language it was written in.
    const config = examConfigSchema.parse({ title: "测验", types: ["coding"], count: 1 });
    const { examId } = await withUser(u, (tx) => createExam(tx, u, config));
    const [item] = await withUser(u, (tx) => tx<{ id: string }[]>`SELECT id FROM exam_items WHERE ${tx.owner()} AND exam_id = ${examId}`);
    await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: item.id, response: { kind: "code", code: "x", language: "go" } }));
    await withUser(u, (tx) => submitExam(tx, u, examId, false, new Map([[item.id, { correct: false, score: 0.5, detail: { verdict: "RE", passed: 1, total: 2, by: "server" } }]])));

    const { rows, questions } = await withUser(u, async (tx) => ({ rows: await judgedSubmissions(tx, null), questions: await codingQuestions(tx) }));
    const stats = codingStats(rows, questions, (l) => l);
    expect(stats.totals).toMatchObject({ tried: 1, solved: 1, submissions: 5, accepted: 2, firstTry: 0, attemptsToPass: 3, medianMs: 3501 });
    expect(stats.languages.map((l) => [l.name, l.submissions])).toEqual([["python", 4], ["go", 1]]);
    expect(stats.tags.map((t) => t.name)).toEqual(["数学"]);
    expect(rows.find((r) => r.examId)).toMatchObject({ examId, verdict: "RE", language: "go" });

    expect(await withUser(u, (tx) => submissionCounts(tx, q.id))).toEqual({ total: 4, accepted: 2 });
    expect((await withUser(u, (tx) => questionSubmissions(tx, q.id, 2))).map((s) => s.code)).toEqual(["# AC", "# AC"]);
    // Nothing before the range, and nothing of another account.
    expect(await withUser(u, (tx) => judgedSubmissions(tx, new Date(Date.now() + 60_000)))).toEqual([]);
    expect(await withUser(other, async (tx) => [(await judgedSubmissions(tx, null)).length, (await codingQuestions(tx)).size, (await submissionCounts(tx)).total, (await questionSubmissions(tx, q.id, 5)).length])).toEqual([0, 0, 0, 0]);
  });
});
