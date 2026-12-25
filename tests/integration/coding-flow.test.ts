import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { setJudgeForTesting } from "@/lib/judge";
import { judgeRoute } from "@/lib/coding-languages";
import { RESULT_MARK } from "@/lib/coding-function";
import { questionInput } from "@/lib/validation/schemas";
import type { ExecuteRequest } from "@/lib/judge";
import { createQuestion } from "@/features/questions/service";
import { runCustomOnJudge, runOnJudge } from "@/features/questions/coding-judge";
import { answerItem, createSession, openSessionView } from "@/features/practice/service";
import { itemSubmissions, submitCode } from "@/features/practice/coding";
import { examConfigSchema } from "@/features/exams/schemas";
import { browserGrades, codingAnswers, createExam, getExamView, saveExamAnswer, submitExam } from "@/features/exams/service";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => setJudgeForTesting(null));

const base = { keyPointsMd: "", personalAnswerMd: "", pitfallsMd: "", answerMd: "略" };

describe("排序题 and 代码输出题", () => {
  it("are stored, shuffled away from the answer, and graded in practice and exams", async () => {
    const u = await createUser();
    const ordering = await withUser(u, (tx) =>
      createQuestion(tx, u, questionInput.parse({ ...base, type: "ordering", prompt: "TCP 三次握手的顺序", options: [{ id: "a", md: "SYN" }, { id: "b", md: "SYN+ACK" }, { id: "c", md: "ACK" }] })),
    );
    const output = await withUser(u, (tx) =>
      createQuestion(tx, u, questionInput.parse({ ...base, type: "output", prompt: "输出什么？", answerKey: { language: "javascript", code: "console.log(1); setTimeout(() => console.log(3)); Promise.resolve().then(() => console.log(2));", expected: "1\n2\n3\n" } })),
    );
    // The explanation defaults to the answer.
    const empty = questionInput.parse({ ...base, answerMd: "", type: "ordering", prompt: "p", options: [{ id: "a", md: "一" }, { id: "b", md: "二" }] });
    expect(empty.answerMd).toContain("1. 一");

    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [ordering.id, output.id], {}));
    const view = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    const o = view.items.find((i) => i.type === "ordering")!;
    expect(o.options!.map((x) => x.id)).not.toEqual(["a", "b", "c"]);
    expect(o.authoredOrder).toEqual(["a", "b", "c"]);
    const half = await withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: o.id, response: { kind: "order", order: ["a", "c", "b"] } }));
    expect(half).toMatchObject({ correct: false, score: 2 / 3 });
    const out = view.items.find((i) => i.type === "output")!;
    const right = await withUser(u, (tx) => answerItem(tx, u, { sessionId, itemId: out.id, response: { kind: "text", text: "1\n2\n3  \n\n" } }));
    expect(right).toMatchObject({ correct: true, score: 1 });

    const { examId } = await withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ types: ["ordering", "output"] })));
    const exam = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    if (exam.status !== "active") throw new Error("exam should be active");
    // The snippet is shown; its output is not.
    const snippet = exam.items.find((i) => i.type === "output")!;
    expect(snippet.snippet?.code).toContain("setTimeout");
    expect(JSON.stringify(exam.items)).not.toContain("1\\n2\\n3");
    await withUser(u, async (tx) => {
      await saveExamAnswer(tx, u, { examId, itemId: exam.items.find((i) => i.type === "ordering")!.id, response: { kind: "order", order: ["a", "b", "c"] } });
      await saveExamAnswer(tx, u, { examId, itemId: snippet.id, response: { kind: "text", text: "1\n3\n2" } });
    });
    await withUser(u, (tx) => submitExam(tx, u, examId));
    const done = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    expect(done.items.map((i) => [i.type, (i as { isCorrect: boolean | null }).isCorrect])).toEqual([
      ["ordering", true],
      ["output", false],
    ]);
  });
});

describe("judging coding answers", () => {
  const coding = (answerKey: Record<string, unknown>, hidden: { stdin: string; expected: string }[]) => ({ ...base, type: "coding", prompt: "两数之和", answerKey, judgeCases: hidden });

  it("grades exam answers judged in the browser over every case and keeps the failed public sample", async () => {
    const u = await createUser();
    const q = await withUser(u, (tx) =>
      createQuestion(tx, u, questionInput.parse(coding({ language: "python", mode: "oi", samples: [{ stdin: "1 2", expected: "3" }, { stdin: "2 3", expected: "5" }] }, [1, 2, 3].map((n) => ({ stdin: `${n} ${n}`, expected: `${2 * n}` }))))),
    );
    const { examId } = await withUser(u, (tx) => createExam(tx, u, examConfigSchema.parse({ types: ["coding"] })));
    const exam = (await withUser(u, (tx) => getExamView(tx, u, examId)))!;
    const itemId = exam.items[0].id;
    expect(exam.items[0].questionId).toBe(q.id);
    await withUser(u, (tx) => saveExamAnswer(tx, u, { examId, itemId, response: { kind: "code", code: "print(0)", language: "python" } }));
    const answers = await withUser(u, (tx) => codingAnswers(tx, examId));
    const route = (language: string, key: { style?: "stdio" | "function" | "sql" }) => judgeRoute("browser", language, [], key);
    // A result over the wrong number of cases (e.g. only the practice share) is not trusted.
    expect(browserGrades(answers, [{ itemId, verdict: "WA", passed: 2, total: 3 }], route).size).toBe(0);
    const judged = browserGrades(answers, [{ itemId, verdict: "WA", passed: 3, total: 5, sample: { index: 1, verdict: "WA", actual: "6\n" } }], route);
    await withUser(u, (tx) => submitExam(tx, u, examId, false, judged));
    const [item] = (await withUser(u, (tx) => getExamView(tx, u, examId)))!.items as { score: number | null; isCorrect: boolean | null; judgeResult: unknown }[];
    expect(item).toMatchObject({ isCorrect: false, score: 0.6 });
    // The sample's input and expected output come from the question, not the browser.
    expect(item.judgeResult).toEqual({ verdict: "WA", passed: 3, total: 5, by: "browser", sample: { index: 1, verdict: "WA", input: "2 3", expected: "5", actual: "6\n" } });
  });

  it("gets each case's output from the judge service, judges 60 % in practice, runs functions with their harness and keeps SQL off the server", async () => {
    const u = await createUser();
    const fn = await withUser(u, (tx) =>
      createQuestion(tx, u, questionInput.parse(coding({ language: "javascript", style: "function", samples: [{ stdin: "f(1)", expected: "[0, 1]" }] }, [2, 3, 4, 5].map((n) => ({ stdin: `f(${n})`, expected: "[0,1]" }))))),
    );
    const calls: ExecuteRequest[] = [];
    setJudgeForTesting({
      name: "test",
      available: true,
      run: async () => ({ status: "error", message: "/execute is used" }),
      execute: async (req) => {
        calls.push(req);
        return { status: "executed", results: req.task.cases.map((c) => ({ verdict: "OK" as const, stdout: `log ${c.stdin}\n${RESULT_MARK}${c.stdin === "f(3)" ? "[1,0]" : "[0,1]"}\n` })) };
      },
    });
    const [run] = await runOnJudge(u, fn.id, "javascript", "function f() {}", "practice");
    // 5 cases → the first 3 in practice; the third (f(3)) returned the wrong value.
    expect(run).toMatchObject({ verdict: "WA", passed: 2, total: 3 });
    expect(run.cases).toEqual([
      { verdict: "AC", output: "[0,1]", logs: "log f(1)" },
      { verdict: "AC", output: "[0,1]", logs: "log f(2)" },
      { verdict: "WA", output: "[1,0]", logs: "log f(3)" },
    ]);
    expect(calls[0].code).toContain("__zlMain");
    expect((await runOnJudge(u, fn.id, "javascript", "function f() {}", "all"))[0]).toMatchObject({ passed: 4, total: 5 });
    expect(await runCustomOnJudge(u, fn.id, "javascript", "function f() {}", "f(9)")).toEqual({ verdict: "AC", output: "[0,1]", logs: "log f(9)" });
    await expect(runOnJudge(u, fn.id, "java", "class Main {}", "practice")).rejects.toMatchObject({ code: "VALIDATION" });

    const sql = await withUser(u, (tx) =>
      createQuestion(tx, u, questionInput.parse(coding({ language: "sql", style: "sql", samples: [{ stdin: "CREATE TABLE t(x);", expected: "1" }] }, []))),
    );
    const before = calls.length;
    await expect(runOnJudge(u, sql.id, "sql", "SELECT 1", "practice")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(runCustomOnJudge(u, sql.id, "sql", "SELECT 1", "")).rejects.toMatchObject({ code: "VALIDATION" });
    expect(calls.length).toBe(before);
  });

  it("sends typed functions and MySQL queries to the judge service in its own form, and shows messages at the learner's lines", async () => {
    const u = await createUser();
    const signature = { name: "add", params: [{ name: "a", type: "int" }, { name: "b", type: "int" }], returns: "int" };
    const typed = await withUser(u, (tx) => createQuestion(tx, u, questionInput.parse(coding({ language: "java", style: "function", signature, samples: [{ stdin: "add(1, 2)", expected: "3" }] }, []))));
    const mysql = await withUser(u, (tx) => createQuestion(tx, u, questionInput.parse(coding({ language: "sql", style: "sql", sqlDialect: "mysql", samples: [{ stdin: "CREATE TABLE t(x INT); INSERT INTO t VALUES (2), (1);", expected: "1\n2" }] }, []))));
    const calls: ExecuteRequest[] = [];
    let reply: { verdict: "OK" | "CE"; stdout?: string; message?: string } = { verdict: "OK", stdout: `${RESULT_MARK}3\n` };
    setJudgeForTesting({ name: "test", available: true, run: async () => ({ status: "error", message: "/execute is used" }), execute: async (req) => (calls.push(req), { status: "executed", results: req.task.cases.map(() => reply) }) });

    const code = "class Solution { public int add(int a, int b) { return a + b; } }";
    expect((await runOnJudge(u, typed.id, "java", code, "all"))[0]).toMatchObject({ verdict: "AC", passed: 1 });
    expect(calls[0].language).toBe("java");
    expect(calls[0].code).toContain(code);
    // The program reads tokens, not the call.
    expect(calls[0].task.cases[0].stdin.trim().split(/\s+/)).toEqual(["1", "2"]);
    await expect(runCustomOnJudge(u, typed.id, "java", code, "add(1)")).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("调用无效") });
    await expect(runOnJudge(u, typed.id, "rust", "fn add() {}", "all")).rejects.toMatchObject({ code: "VALIDATION" });
    expect(calls).toHaveLength(1);

    reply = { verdict: "OK", stdout: "2\n1\n", message: "列：x" };
    expect((await runOnJudge(u, mysql.id, "sql", "SELECT x FROM t", "all"))[0]).toMatchObject({ verdict: "AC", cases: [{ verdict: "AC", output: "2\n1\n" }] });
    expect(calls[1]).toMatchObject({ language: "mysql", code: "SELECT x FROM t" });
    expect(Object.keys(calls[1].task.languages)).toContain("mysql");
    reply = { verdict: "CE", message: "ERROR 1064 (42000): near 'SELEC'" };
    expect(await runCustomOnJudge(u, mysql.id, "sql", "SELEC", "")).toMatchObject({ verdict: "CE", message: expect.stringContaining("1064") });
    await expect(runOnJudge(u, mysql.id, "python", "print(1)", "all")).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("stores an SQL answer as plain text: statements in it never run against the site's database", async () => {
    const u = await createUser();
    const q = await withUser(u, (tx) =>
      createQuestion(tx, u, questionInput.parse(coding({ language: "sql", style: "sql", samples: [{ stdin: "CREATE TABLE t(x);", expected: "" }] }, []))),
    );
    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], {}));
    const [item] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    const code = "'); DROP TABLE questions; --\nDROP TABLE code_submissions; DELETE FROM users; SELECT 1";
    await withUser(u, (tx) =>
      submitCode(tx, u, { sessionId, itemId: item.id, language: "sql", code, result: { verdict: "WA", passed: 0, total: 1 }, judgedBy: "browser", viewedAnswer: false, requestId: randomUUID(), expectedStateVersion: 0 }),
    );
    const [saved] = (await withUser(u, (tx) => itemSubmissions(tx, [item.id]))).get(item.id)!;
    expect(saved.code).toBe(code);
    const [{ n }] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${tx.owner()} AND id = ${q.id}`);
    expect(n).toBe(1);
  });
});

describe("背题模式", () => {
  it("is kept with the session", async () => {
    const u = await createUser();
    const q = await withUser(u, (tx) => createQuestion(tx, u, questionInput.parse({ ...base, type: "essay", prompt: "什么是闭包？", answerMd: "函数与其词法环境" })));
    const plain = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], {}));
    expect((await withUser(u, (tx) => openSessionView(tx, plain.sessionId)))!.recite).toBe(false);
    await withUser(u, (tx) => tx`UPDATE practice_sessions SET status = 'completed' WHERE ${tx.owner()} AND id = ${plain.sessionId}`);
    const recite = await withUser(u, (tx) => createSession(tx, u, "custom", [q.id], { mode: "practice", recite: true }));
    expect((await withUser(u, (tx) => openSessionView(tx, recite.sessionId)))!.recite).toBe(true);
  });
});
