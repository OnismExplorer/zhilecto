import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { setJudgeForTesting } from "@/lib/judge";
import { createQuestion } from "@/features/questions/service";
import { createSession, openSessionView } from "@/features/practice/service";
import { acceptedRating, submitCode } from "@/features/practice/coding";
import { judgeQuestionCode, questionPracticeCases, runOnJudge } from "@/features/questions/coding-judge";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => setJudgeForTesting(null));

const CODING = {
  ...QUESTION,
  type: "coding" as const,
  answerKey: { language: "python" as const, starter: "", samples: [{ stdin: "1 2", expected: "3" }, { stdin: "2 2", expected: "4" }] },
  judgeCases: [{ stdin: "10 20", expected: "30" }, { stdin: "3 4", expected: "7" }, { stdin: "5 5", expected: "10" }],
};

async function practise(u: string) {
  const q = await withUser(u, (tx) => createQuestion(tx, u, CODING));
  const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], {}));
  const [item] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
  return { q, sessionId, item };
}

const submission = (sessionId: string, itemId: string, verdict: "AC" | "WA", passed: number, extra: { viewedAnswer?: boolean; stateVersion?: number } = {}) => ({
  sessionId,
  itemId,
  language: "javascript",
  code: `// ${verdict}`,
  result: { verdict, passed, total: 3 },
  judgedBy: "browser" as const,
  viewedAnswer: extra.viewedAnswer ?? false,
  requestId: randomUUID(),
  expectedStateVersion: extra.stateVersion ?? 0,
});

describe("coding practice", () => {
  it("rates from the result: first try 熟悉, after failures 模糊, after viewing the answer 不会", () => {
    expect(acceptedRating(0, false)).toBe("good");
    expect(acceptedRating(2, false)).toBe("hard");
    expect(acceptedRating(0, true)).toBe("again");
  });

  it("keeps every submission, rates once on the first accepted one and allows resubmitting", async () => {
    const u = await createUser();
    const { q, sessionId, item } = await practise(u);
    // Practice judges the first 60 % of the 5 cases (samples first): the view counts them, and they are fetched to be judged.
    expect(item).toMatchObject({ caseCount: 3, caseTotal: 5 });
    expect(await withUser(u, (tx) => questionPracticeCases(tx, q.id))).toEqual([...CODING.answerKey.samples, CODING.judgeCases[0]]);

    const wrong = await withUser(u, (tx) => submitCode(tx, u, submission(sessionId, item.id, "WA", 2)));
    expect(wrong.rated).toBeNull();
    const ok = await withUser(u, (tx) => submitCode(tx, u, submission(sessionId, item.id, "AC", 3)));
    expect(ok.rated).toMatchObject({ rating: "hard", sessionCompleted: true });
    // Further submissions are recorded without rating again.
    const again = await withUser(u, (tx) => submitCode(tx, u, submission(sessionId, item.id, "AC", 3)));
    expect(again.rated).toBeNull();

    const view = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    expect(view.items[0]).toMatchObject({ status: "rated", rating: "hard", isCorrect: true, response: { kind: "code", language: "javascript" } });
    expect(view.items[0].submissions!.map((s) => s.verdict)).toEqual(["AC", "AC", "WA"]);
    expect(view.items[0].caseCount).toBe(3);
    const [{ n }] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE question_id = ${q.id}`);
    expect(Number(n)).toBe(1);
  });

  it("records a pass after viewing the answer as 不会 and rejects stale browser results", async () => {
    const u = await createUser();
    const { sessionId, item } = await practise(u);
    await expect(withUser(u, (tx) => submitCode(tx, u, { ...submission(sessionId, item.id, "AC", 2), result: { verdict: "AC", passed: 2, total: 2 } }))).rejects.toMatchObject({ code: "CONFLICT" });
    const res = await withUser(u, (tx) => submitCode(tx, u, submission(sessionId, item.id, "AC", 3, { viewedAnswer: true })));
    expect(res.rated?.rating).toBe("again");
  });

  it("does not accept submissions for another account's session", async () => {
    const u = await createUser(), other = await createUser();
    const { sessionId, item } = await practise(u);
    await expect(withUser(other, (tx) => submitCode(tx, other, submission(sessionId, item.id, "AC", 3)))).rejects.toMatchObject({ code: "NOT_FOUND" });
    const [{ n }] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM code_submissions`);
    expect(Number(n)).toBe(0);
  });

  it("judges on the service in the chosen language, each public sample on its own", async () => {
    const u = await createUser();
    const { q } = await practise(u);
    const seen: { language: string; cases: number }[] = [];
    setJudgeForTesting({
      name: "test",
      available: true,
      run: async (req) => {
        seen.push({ language: req.language, cases: req.task?.cases.length ?? 0 });
        return { status: "judged", passed: req.task!.cases.length, total: req.task!.cases.length, verdict: "AC" };
      },
    });
    const samples = await runOnJudge(u, q.id, "java", "class Main {}", "samples");
    expect(samples).toHaveLength(2);
    expect(await runOnJudge(u, q.id, "java", "class Main {}", "all")).toEqual([{ verdict: "AC", passed: 5, total: 5, message: undefined }]);
    // Practice: the first 60 %.
    expect(await runOnJudge(u, q.id, "java", "class Main {}", "practice")).toEqual([{ verdict: "AC", passed: 3, total: 3, message: undefined }]);
    expect(seen).toEqual([{ language: "java", cases: 1 }, { language: "java", cases: 1 }, { language: "java", cases: 5 }, { language: "java", cases: 3 }]);
    // Exams judge in the language the answer was written in, on every case.
    expect(await judgeQuestionCode(u, q.id, "fn main() {}", "rust")).toMatchObject({ correct: true, score: 1, detail: { verdict: "AC", passed: 5, total: 5, by: "server" } });
    expect(seen.at(-1)?.language).toBe("rust");
  });
});
