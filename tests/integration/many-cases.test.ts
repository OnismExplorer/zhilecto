import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { setJudgeForTesting, type ExecuteRequest, type ExecuteResult } from "@/lib/judge";
import { watchJudge, withJudgeDetail, type JudgeProgress } from "@/lib/judge/progress";
import { casesBytes, CODING_LIMITS, type CodingCase } from "@/lib/coding-task";
import { questionInput } from "@/lib/validation/schemas";
import { createQuestion, getEditableQuestion, getQuestion, updateQuestion } from "@/features/questions/service";
import { listRevisions } from "@/features/revisions/service";
import { restoreQuestionRevision } from "@/features/revisions/restore";
import { judgePractice, judgeQuestionCode, questionCaseTotals, questionPracticeCases, runOnJudge } from "@/features/questions/coding-judge";
import { createSession, openSessionView } from "@/features/practice/service";
import { submitCode } from "@/features/practice/coding";
import { examConfigSchema } from "@/features/exams/schemas";
import { browserGrades, codingAnswerCases, codingAnswers, createExam, getExamView, saveExamAnswer, submitExam } from "@/features/exams/service";
import { commitRestore, exportBackup, readBackupUpload, validateBackup } from "@/features/import-export/backup-service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => setJudgeForTesting(null));

const samples = [{ stdin: "1 1\n", expected: "2\n" }, { stdin: "2 2\n", expected: "4\n" }];
/** The largest question there is: 1000 cases, close to 4 MB, with everything JSON has to escape. */
const filler = `${"数据 \"引号\" \\ 制表\t".repeat(120)}\n`;
const hidden: CodingCase[] = Array.from({ length: CODING_LIMITS.cases - samples.length }, (_, i) => ({ stdin: `${i} ${i}\n${filler}`, expected: `${2 * i}\n` }));
const input = (extra: Record<string, unknown> = {}) =>
  questionInput.parse({ ...QUESTION, sourceUrl: "", sourceNote: "", externalId: "", type: "coding", title: "求和", answerKey: { language: "python", mode: "oi", timeLimitMs: 2000, samples }, judgeCases: hidden, ...extra });

/** A judge service that gets to `perRequest` cases before its time is up. */
function judge(perRequest: number, answer: (stdin: string, n: number) => { verdict: "OK" | "CE" | "TLE" | "RE"; stdout?: string; message?: string }) {
  const requests: number[] = [];
  let n = 0;
  setJudgeForTesting({
    name: "test",
    available: true,
    run: async () => ({ status: "unavailable" }),
    execute: async (req: ExecuteRequest): Promise<ExecuteResult> => {
      requests.push(req.task.cases.length);
      expect(req.budgetMs).toBeGreaterThan(0);
      return { status: "executed", results: req.task.cases.slice(0, perRequest).map((c) => ({ timeMs: 3, ...answer(c.stdin, n++) })) };
    },
  });
  return requests;
}
const sum = (stdin: string) => ({ verdict: "OK" as const, stdout: `${stdin.split("\n")[0].split(" ").reduce((a, b) => a + Number(b), 0)}\n` });

describe("a question with a thousand cases", () => {
  it("is saved, counted and edited whole, and only loaded whole to be edited", async () => {
    expect(casesBytes([...samples, ...hidden])).toBeGreaterThan(3_500_000);
    const u = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, input()));
    const stored = (await withUser(u, (tx) => getEditableQuestion(tx, q.id)))!;
    expect(stored.judgeCases).toEqual(hidden);
    expect(await withUser(u, (tx) => getQuestion(tx, q.id))).not.toHaveProperty("judgeCases");
    expect((await withUser(u, (tx) => questionCaseTotals(tx, [q.id]))).get(q.id)).toBe(1000);
    const other = await createUser();
    expect((await withUser(other, (tx) => questionCaseTotals(tx, [q.id]))).size).toBe(0);

    const session = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], {}));
    const view = (await withUser(u, (tx) => openSessionView(tx, session.sessionId)))!;
    expect(view.items[0]).toMatchObject({ caseCount: 600, caseTotal: 1000 });
    expect(JSON.stringify(view).length).toBeLessThan(20_000);
    expect(await withUser(u, (tx) => questionPracticeCases(tx, q.id))).toEqual([...samples, ...hidden].slice(0, 600));
  });

  it("keeps its hidden cases when an update does not mention them, and when an old version comes back", async () => {
    const u = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, input()));
    const { judgeCases: _, ...rest } = input({ title: "改名" });
    const { version } = await withUser(u, (tx) => updateQuestion(tx, u, q.id, 1, rest, { keepRevision: true }));
    const cases = async () => (await withUser(u, (tx) => getEditableQuestion(tx, q.id)))!.judgeCases;
    expect(await cases()).toHaveLength(998);
    const [revision] = await withUser(u, (tx) => listRevisions(tx, "question", q.id));
    const restored = await withUser(u, (tx) => restoreQuestionRevision(tx, u, q.id, revision.id, version));
    expect((await withUser(u, (tx) => getQuestion(tx, q.id)))!.title).toBe("求和");
    expect(await cases()).toHaveLength(998);
    // An empty list, or another type, does remove them.
    const { version: next } = await withUser(u, (tx) => updateQuestion(tx, u, q.id, restored.version, input({ judgeCases: [] })));
    expect(await cases()).toEqual([]);
    await withUser(u, (tx) => updateQuestion(tx, u, q.id, next, input({ judgeCases: hidden.slice(0, 3) })));
    await withUser(u, (tx) => updateQuestion(tx, u, q.id, next + 1, input({ type: "essay", answerKey: null, judgeCases: undefined })));
    expect(await cases()).toEqual([]);
  });

  it("travels in a backup", async () => {
    const u = await createUser(), other = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, input()));
    await withUser(u, (tx) => createQuestion(tx, u, input({ title: "第二题" })));
    const json = await exportBackup(u);
    expect(validateBackup(json).errors).toEqual([]);
    const upload = await readBackupUpload(new TextEncoder().encode(json));
    if ("error" in upload) throw new Error(upload.error);
    await withUser(other, (tx) => commitRestore(tx, other, upload, randomUUID()));
    const rows = await withUser(other, (tx) => tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()}`);
    expect(rows).toHaveLength(2);
    for (const r of rows) expect((await withUser(other, (tx) => getEditableQuestion(tx, r.id)))!.judgeCases).toEqual(hidden);
  });
});

describe("judging a thousand cases", () => {
  const add = async (extra: Record<string, unknown> = {}) => {
    const u = await createUser();
    return { u, id: (await withUser(u, (tx) => createQuestion(tx, u, input(extra)))).id };
  };

  it("asks for the rest until every case has run, telling how far it is, and returns little of it", async () => {
    const { u, id } = await add();
    const requests = judge(150, (stdin, n) => (n === 420 || n === 500 ? { verdict: "OK", stdout: "wrong\n" } : sum(stdin)));
    const seen: JudgeProgress[] = [];
    const run = await watchJudge({ report: (p) => seen.push(p) }, () => judgePractice(u, id, "python", "code"));
    expect(run).toMatchObject({ verdict: "WA", passed: 598, total: 600, stuck: { index: 420, input: hidden[418].stdin, expected: hidden[418].expected } });
    expect(requests.length).toBeGreaterThanOrEqual(4);
    expect(seen.map((p) => p.done)).toEqual([0, 150, 300, 450, 600]);
    expect(seen.every((p) => p.total === 600)).toBe(true);
    expect(run.cases).toHaveLength(600);
    expect(run.cases![0]).toMatchObject({ verdict: "AC", output: "2\n" });
    expect(run.cases![420]).toMatchObject({ verdict: "WA", output: "wrong\n" });
    // Of the other hidden cases only the verdict and the time leave the server.
    expect(run.cases![419]).toEqual({ verdict: "AC", timeMs: 3 });
    expect(run.cases![500]).toEqual({ verdict: "WA", timeMs: 3 });
  });

  it("stops at a compile error, at three timeouts at the start, and when timeouts took two minutes", async () => {
    const { u, id } = await add();
    let requests = judge(100, () => ({ verdict: "CE", message: "syntax error" }));
    expect(await judgePractice(u, id, "python", "code")).toMatchObject({ verdict: "CE", passed: 0, total: 600 });
    expect(requests).toHaveLength(1);
    requests = judge(100, () => ({ verdict: "TLE" }));
    expect(await judgePractice(u, id, "python", "code")).toMatchObject({ verdict: "TLE", passed: 0, total: 600 });
    expect(requests).toHaveLength(1);
    // Every second case hangs for the 2 s limit: after 60 of them the rest is not run.
    requests = judge(50, (stdin, n) => (n % 2 ? { verdict: "TLE" } : sum(stdin)));
    const [run] = await runOnJudge(u, id, "python", "code", "all");
    expect(run).toMatchObject({ verdict: "TLE", passed: 75, total: 1000 });
    expect(run.cases!.at(-1)).toMatchObject({ verdict: "TLE", message: expect.stringContaining("2 分钟") });
    expect(requests).toHaveLength(3);
  });

  it("ends when whoever waits for it leaves", async () => {
    const { u, id } = await add();
    const requests = judge(100, sum);
    const stop = new AbortController();
    await expect(watchJudge({ report: (p) => p.done >= 200 && stop.abort(), signal: stop.signal }, () => judgePractice(u, id, "python", "code"))).rejects.toMatchObject({ message: "判题已停止。" });
    expect(requests).toHaveLength(2);
  });

  it("says which answer of an exam it is at", async () => {
    const { u, id } = await add();
    judge(500, sum);
    const seen: JudgeProgress[] = [];
    await watchJudge({ report: (p) => seen.push(p) }, () => withJudgeDetail({ answer: 2, answers: 3 }, () => judgeQuestionCode(u, id, "code", "python")));
    expect(seen.at(-1)).toEqual({ done: 1000, total: 1000, answer: 2, answers: 3 });
  });

  it("records a practice result only when it covers the cases there are now", async () => {
    const { u, id } = await add();
    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [id], {}));
    const [item] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    const submit = (total: number) =>
      withUser(u, (tx) => submitCode(tx, u, { sessionId, itemId: item.id, language: "python", code: "x", result: { verdict: "AC", passed: total, total }, judgedBy: "browser", viewedAnswer: false, requestId: randomUUID(), expectedStateVersion: 0 }));
    await expect(submit(30)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await submit(600)).rated).toMatchObject({ rating: "good" });
  });
});

describe("an exam with a thousand cases", () => {
  const code = { kind: "code" as const, code: "print(1)", language: "python" as const };
  async function sit() {
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, input()));
    const { examId } = await withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ types: ["coding"], durationMinutes: 30 })));
    const exam = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId: exam.items[0].id, response: code }));
    return { u, examId, itemId: exam.items[0].id };
  }

  it("lists its answers without their cases, which come one answer at a time and never without an answer", async () => {
    const { u, examId, itemId } = await sit();
    const [answer] = await withUser(u, (tx) => codingAnswers(tx, examId));
    expect(answer).toMatchObject({ id: itemId, caseTotal: 1000 });
    expect(answer).not.toHaveProperty("judgeCases");
    expect(await withUser(u, (tx) => codingAnswerCases(tx, examId, itemId))).toEqual([...samples, ...hidden]);
    await withUser(u, (tx) => submitExam(tx, u, examId));
    expect(await withUser(u, (tx) => codingAnswerCases(tx, examId, itemId))).toEqual([]);
  });

  it("takes browser results over all of them only", async () => {
    const { u, examId, itemId } = await sit();
    const answers = await withUser(u, (tx) => codingAnswers(tx, examId));
    const judged = (total: number) => browserGrades(answers, [{ itemId, verdict: "WA", passed: total - 1, total }], () => "browser");
    expect(judged(600).size).toBe(0);
    expect(judged(1000).get(itemId)).toMatchObject({ correct: false, score: 0.999, detail: { passed: 999, total: 1000, by: "browser" } });
  });

  it("still grades an answer when the exam was closed while the judge was at work", async () => {
    const { u, examId, itemId } = await sit();
    const grades = browserGrades(await withUser(u, (tx) => codingAnswers(tx, examId)), [{ itemId, verdict: "AC", passed: 1000, total: 1000 }], () => "browser");
    // Its time ran out meanwhile, and another page handed it in without grades.
    await withUser(u, (tx) => submitExam(tx, u, examId, true));
    const result = async () => {
      const exam = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
      return exam.status === "submitted" ? exam.items[0] : null;
    };
    expect(await result()).toMatchObject({ isCorrect: null, score: null });
    await withUser(u, (tx) => submitExam(tx, u, examId, true, grades));
    expect(await result()).toMatchObject({ isCorrect: true, score: 1, judgeResult: { passed: 1000, total: 1000 } });
    // A grade that is there is never replaced.
    await withUser(u, (tx) => submitExam(tx, u, examId, true, new Map([[itemId, { correct: false, score: 0 }]])));
    expect(await result()).toMatchObject({ isCorrect: true, score: 1 });
  });
});
