import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/lib/db/core";
import type { CodingKey } from "@/lib/question-types";
import type { CodingCase, CodingStyle, Verdict } from "@/lib/coding-task";
import { problemSchema, restOfCases, TIMEOUTS_TO_STOP } from "../../../services/judge/contracts";
import { taskHash } from "../../../services/judge/task-hash";
import { CHECKER_LIMITS, checkerStdin, checkerVerdict, codingScore, EXECUTE_CHUNK, outputMatches, practiceCases, programOutput } from "@/lib/coding-task";
import { supportsFunctionStyle, withFunctionHarness } from "@/lib/coding-function";
import { getJudge } from "@/lib/judge";
import { ActionFailure } from "@/lib/action-failure";

// CE IDs are operator-configurable; the Docker executor uses only the language keys.
const DEFAULT_IDS: Record<string, number> = { javascript: 63, typescript: 74, python: 71, java: 62, go: 60, cpp: 54, c: 50, rust: 73, shell: 46 };
const languageIds = (): Record<string, number> => (process.env.JUDGE_LANGUAGE_IDS ? JSON.parse(process.env.JUDGE_LANGUAGE_IDS) : DEFAULT_IDS);

/** Languages the configured judge accepts (empty when no judge is configured). */
export function serverJudgeLanguages(): string[] {
  if (!getJudge().available) return [];
  return Object.entries(languageIds()).filter(([, v]) => Number.isInteger(v) && v > 0).map(([k]) => k);
}

type JudgeSettings = { mode: "acm" | "oi"; language: string; samples: CodingCase[]; hidden: CodingCase[]; key: CodingKey };

async function loadQuestion(tx: Tx, questionId: string): Promise<JudgeSettings | null> {
  const [q] = await tx<{ answerKey: CodingKey; judgeCases: CodingCase[] }[]>`SELECT answer_key,judge_cases FROM questions WHERE ${tx.owner()} AND id=${questionId} AND type='coding' AND archived_at IS NULL`;
  if (!q) return null;
  return { mode: q.answerKey.mode ?? "oi", language: q.answerKey.language, samples: q.answerKey.samples ?? [], hidden: q.judgeCases ?? [], key: q.answerKey };
}

function task(key: Pick<CodingKey, "comparison" | "timeLimitMs" | "memoryLimitMb">, language: string, cases: CodingCase[]) {
  const id = languageIds()[language];
  if (!Number.isInteger(id) || id <= 0) throw new ActionFailure("VALIDATION", "判题服务不支持这种语言");
  // Checker questions are only executed there (/execute); the website runs the checker.
  const t = problemSchema.parse({ languages: { [language]: id }, cases,
    comparison: key.comparison === "checker" ? "exact" : (key.comparison ?? "tokens"), cpuSeconds: (key.timeLimitMs ?? 2000) / 1000,
    // The limit is on processor time; a busy judge host, or a program that sleeps, gets longer on the clock.
    wallSeconds: Math.min(20, ((key.timeLimitMs ?? 2000) / 1000) * 2 + 1), memoryKb: (key.memoryLimitMb ?? 250) * 1024 });
  return { task: t, taskHash: taskHash(t) };
}

/**
 * What an AI Coding evaluation of a question judges with: its settings and every case, and a hash
 * of all that decides a verdict (an evaluation refuses to go on once it changed). Null: the
 * question has no cases of its own (the judge host's catalog may).
 */
export async function evaluationTask(tx: Tx, questionId: string) {
  const q = await loadQuestion(tx, questionId);
  if (!q) return null;
  const cases = scoped(q, "all");
  if (!cases.length) return null;
  const style = styleOf(q.key);
  if (style === "sql" || q.language === "sql") throw new ActionFailure("VALIDATION", "SQL 题只在浏览器的沙箱数据库中运行，不支持 AI 编程评测。");
  if (style === "function" && !supportsFunctionStyle(q.language)) throw new ActionFailure("VALIDATION", "函数模式的 AI 编程评测只支持 JavaScript、TypeScript 和 Python。");
  const { taskHash: base } = task(q.key, q.language, cases);
  const checker = q.key.comparison === "checker" && style === "stdio" ? q.key.checker : undefined;
  const hash = style === "stdio" && !checker ? base : createHash("sha256").update(JSON.stringify([base, style, checker?.language, checker?.code])).digest("hex");
  return { language: q.language, style, key: q.key, cases, taskHash: hash };
}
export type EvaluationTask = NonNullable<Awaited<ReturnType<typeof evaluationTask>>>;

/** Judges one produced program on every case of an evaluation, by the question's own rules. */
export async function judgeEvaluation(questionId: string, t: EvaluationTask, code: string, signal?: AbortSignal): Promise<ServerRun> {
  checkServerLanguage(t.key, t.language);
  return judgeOnServer(questionId, t.key, t.language, code, t.cases, signal);
}

/** The cases an answer is judged on: every case (exams), or the first 60 % of them (practice). */
export type CaseScope = "all" | "practice";
const scoped = (q: JudgeSettings, scope: CaseScope) => (scope === "practice" ? practiceCases([...q.samples, ...q.hidden]) : [...q.samples, ...q.hidden]);

/** Number of test cases a submission is judged on (practice: the first 60 %). */
export async function questionCaseCount(tx: Tx, questionId: string, scope: CaseScope = "all") {
  const q = await loadQuestion(tx, questionId);
  return q ? scoped(q, scope).length : 0;
}

/** The test cases (public samples first) a practice submission is judged on, for judging and showing them in the learner's own browser. */
export async function questionPracticeCases(tx: Tx, questionId: string): Promise<{ cases: CodingCase[]; total: number }> {
  const q = await loadQuestion(tx, questionId);
  return q ? { cases: scoped(q, "practice"), total: q.samples.length + q.hidden.length } : { cases: [], total: 0 };
}

/** Every test case, for judging an exam answer in the learner's browser when it is submitted. */
export async function questionAllCases(tx: Tx, questionId: string): Promise<CodingCase[]> {
  const q = await loadQuestion(tx, questionId);
  return q ? scoped(q, "all") : [];
}

/** One case on the judge service: its verdict and, when known (/execute), what the program printed. */
export type CaseOutcome = { verdict: Verdict; output?: string; logs?: string; message?: string; timeMs?: number };
export type ServerRun = { verdict: Verdict; passed: number; total: number; message?: string; output?: string; logs?: string; timeMs?: number; cases?: CaseOutcome[]; source?: "remote" | "local" };

const summary = (outcomes: CaseOutcome[]): Omit<ServerRun, "cases"> => {
  const passed = outcomes.filter((o) => o.verdict === "AC").length;
  const first = outcomes.find((o) => o.verdict !== "AC");
  return { verdict: first?.verdict ?? "AC", passed, total: outcomes.length, ...(first?.message ? { message: first.message } : {}) };
};

const styleOf = (key: CodingKey): CodingStyle => key.style ?? "stdio";

/** Whether the judge service runs answers in `language` to this question (SQL never leaves the browser). */
function checkServerLanguage(key: CodingKey, language: string) {
  if (styleOf(key) === "sql" || language === "sql") throw new ActionFailure("VALIDATION", "SQL 题只在浏览器的沙箱数据库中运行，不会发送到服务器。");
  if (styleOf(key) === "function" && !supportsFunctionStyle(language)) throw new ActionFailure("VALIDATION", "函数模式只支持 JavaScript、TypeScript 和 Python。");
  if (!serverJudgeLanguages().includes(language)) throw new ActionFailure("VALIDATION", "判题服务不支持这种语言。");
}

/** A judge service without /execute (it judges only on /run): its answer names no outputs. */
const inlineUnsupported = (e: unknown) => e instanceof ActionFailure && /JUDGE_ALLOW_INLINE_TASKS|判题服务未启用/.test(e.message) && !!getJudge().available;

/** What a compiler or program said, without the sandbox's paths and the frames of the runtime and the function harness. */
export function tidyMessage(text: string): string {
  return text
    // Python: the harness's frames, from the module level to the call of the case.
    .replace(/( *File "[^"]*", line \d+, in <module>\n(?: .*\n)*?)?(?: *File "[^"]*", line \d+, in __zl_main\n(?: {4}.*\n)*)+(?: *File "<case>".*\n(?: {4}.*\n)*)?/g, "")
    // JavaScript: from the case's call down.
    .replace(/\n\s+at (?:eval \()?(?:async )?[^\n]*__zl[\s\S]*?(?=\n(?!\s+at )|$)/g, "")
    .replace(/(?:file:\/\/)?\/(?:work|box)\//g, "")
    .split("\n")
    .filter((l) => !/^\s+at .*(?:\bnode:|\binternal\/)/.test(l) && !/^(?:node:internal\/|Node\.js v\d)/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const timeOf = (r: CaseExecution) => (r.timeMs === undefined ? {} : { timeMs: Math.round(r.timeMs) });
/** What an answer logged: before a function's value, and on standard error. */
const consoleOf = (logs: string, r: CaseExecution) => {
  const text = [logs, r.message ? tidyMessage(r.message) : ""].filter((l) => l.trim()).join("\n");
  return text ? { logs: text.slice(0, 4000) } : {};
};
/** A run that did not finish (compile error, crash, over a limit), with the reason when the service gives one. */
const failedRun = (r: CaseExecution): CaseOutcome => ({
  verdict: EXEC_VERDICT[r.verdict as keyof typeof EXEC_VERDICT],
  ...(r.verdict === "NOT_UTF8" ? { message: "输出不是文本" } : r.message ? { message: tidyMessage(r.message) } : {}),
  ...timeOf(r),
});

/** Runs `code` on every input, a few per request; stops when the rest cannot differ (see restOfCases). */
async function executeCases(language: string, code: string, stdins: string[], limits: { timeLimitMs: number; memoryLimitMb: number }, signal?: AbortSignal): Promise<{ runs: CaseExecution[]; source?: "remote" | "local" }> {
  const runs: CaseExecution[] = [];
  let source: "remote" | "local" | undefined;
  while (runs.length < stdins.length) {
    const done = await executeOnJudge(language, code, stdins.slice(runs.length, runs.length + EXECUTE_CHUNK), limits, signal);
    const part = done.results;
    source = done.source;
    runs.push(...part);
    const rest = runs.length === part.length ? restOfCases(part.slice(0, TIMEOUTS_TO_STOP)) : null;
    if (rest) while (runs.length < stdins.length) runs.push(rest);
  }
  return { runs, ...(source ? { source } : {}) };
}

/**
 * Judges `code` on `cases` on the judge service. Prefers /execute, so each case's output is known
 * (shown with its difference from the expected output) and compared here with the question's
 * rules; a service without /execute judges on /run (verdicts only). A function-style answer runs
 * with its harness; a custom checker decides each finished output.
 */
async function judgeOnServer(questionId: string, key: CodingKey, language: string, code: string, cases: CodingCase[], signal?: AbortSignal): Promise<ServerRun> {
  const style = styleOf(key);
  if (key.comparison === "checker" && style === "stdio") return judgeWithChecker(key, language, code, cases, signal);
  const program = style === "function" ? withFunctionHarness(language, code, "server") : code;
  const judge = getJudge();
  if (judge.execute) {
    try {
      const limits = { timeLimitMs: key.timeLimitMs ?? 2000, memoryLimitMb: key.memoryLimitMb ?? 250 };
      const { runs, source } = await executeCases(language, program, cases.map((c) => c.stdin), limits, signal);
      const outcomes = cases.map((c, i): CaseOutcome => {
        const r = runs[i];
        if (r.verdict !== "OK") return failedRun(r);
        const shown = programOutput(r.stdout ?? "", style);
        const extra = { ...consoleOf(shown.logs, r), ...timeOf(r) };
        if (!shown.returned) return { verdict: "RE", message: "函数没有返回结果：程序在调用结束前退出了", ...extra };
        const ok = outputMatches(shown.output, c.expected, { style, comparison: key.comparison, sqlOrdered: key.sqlOrdered });
        return { verdict: ok ? "AC" : "WA", output: shown.output, ...extra };
      });
      return { ...summary(outcomes), cases: outcomes, ...(source ? { source } : {}) };
    } catch (e) {
      if (!inlineUnsupported(e) || style !== "stdio") throw e;
    }
  }
  const r = await judge.run({ questionId, language, code, ...task(key, language, cases) }, signal);
  if (r.status === "unavailable") throw new ActionFailure("ERROR", "判题服务未启用。");
  if (r.status === "error") throw new ActionFailure("ERROR", `判题失败：${r.message}`);
  return { verdict: r.verdict ?? (r.passed === r.total ? "AC" : "WA"), passed: r.passed, total: r.total, message: r.message, ...(r.source ? { source: r.source } : {}) };
}

/**
 * Runs code on the judge service: on the question's cases (all, or the practice share), or on each
 * public sample (one result per sample, with what it printed when the service says).
 */
export async function runOnJudge(userId: string, questionId: string, language: string, code: string, scope: CaseScope | "samples"): Promise<ServerRun[]> {
  const { withUser } = await import("@/lib/db/core");
  const q = await withUser(userId, (tx) => loadQuestion(tx, questionId));
  if (!q) throw new ActionFailure("NOT_FOUND", "题目不存在或已归档。");
  checkServerLanguage(q.key, language);
  const cases = scope === "samples" ? q.samples : scoped(q, scope);
  if (!cases.length) throw new ActionFailure("VALIDATION", scope === "samples" ? "这道题没有公开样例。" : "这道题没有测试用例，无法判题。");
  if (scope !== "samples") return [await judgeOnServer(questionId, q.key, language, code, cases)];
  // Samples together on /execute (with outputs); one by one on /run, which only reports a total.
  const run = getJudge().execute ? await judgeOnServer(questionId, q.key, language, code, cases) : null;
  if (run?.cases) return run.cases.map((c) => ({ verdict: c.verdict, passed: c.verdict === "AC" ? 1 : 0, total: 1, message: c.message, output: c.output, logs: c.logs, timeMs: c.timeMs }));
  const out: ServerRun[] = [];
  for (const c of cases) out.push(await judgeOnServer(questionId, q.key, language, code, [c]));
  return out;
}

/** Runs code once on an input of the learner's own (no expected output): what it printed, or why it stopped. */
export async function runCustomOnJudge(userId: string, questionId: string, language: string, code: string, stdin: string): Promise<{ verdict: Verdict; output: string; logs?: string; message?: string; timeMs?: number }> {
  const { withUser } = await import("@/lib/db/core");
  const q = await withUser(userId, (tx) => loadQuestion(tx, questionId));
  if (!q) throw new ActionFailure("NOT_FOUND", "题目不存在或已归档。");
  checkServerLanguage(q.key, language);
  const style = styleOf(q.key);
  const program = style === "function" ? withFunctionHarness(language, code, "server") : code;
  const [r] = (await executeOnJudge(language, program, [stdin], { timeLimitMs: q.key.timeLimitMs ?? 2000, memoryLimitMb: q.key.memoryLimitMb ?? 250 })).results;
  if (!r) return { verdict: "RE", output: "" };
  if (r.verdict !== "OK") return { output: "", ...failedRun(r) };
  const shown = programOutput(r.stdout ?? "", style);
  const extra = { ...consoleOf(shown.logs, r), ...timeOf(r) };
  if (!shown.returned) return { verdict: "RE", output: "", message: "函数没有返回结果：程序在调用结束前退出了", ...extra };
  return { verdict: "AC", output: shown.output, ...extra };
}

/** How an exam answer was judged: the score, and the first public sample it failed (shown on the result page). */
export type JudgeDetail = {
  verdict: Verdict;
  passed: number;
  total: number;
  by: "server" | "browser";
  sample?: { index: number; verdict: Verdict; input: string; expected: string; actual?: string; message?: string };
};

/** The first failed public sample of a judged run, when the run says what each case printed. */
export function failedSample(samples: CodingCase[], outcomes: CaseOutcome[] | undefined): JudgeDetail["sample"] {
  const i = outcomes?.findIndex((o, j) => j < samples.length && o.verdict !== "AC") ?? -1;
  if (!outcomes || i < 0) return undefined;
  return { index: i, verdict: outcomes[i].verdict, input: samples[i].stdin, expected: samples[i].expected, ...(outcomes[i].output !== undefined ? { actual: outcomes[i].output } : {}), ...(outcomes[i].message ? { message: outcomes[i].message.slice(0, 2000) } : {}) };
}

/** Grade of an answer (exams): every case, in the language it was written in. Null keeps self-assessment. */
export async function judgeQuestionCode(userId: string, questionId: string, code: string, language?: string): Promise<({ correct: boolean; score: number } & { detail?: JudgeDetail }) | null> {
  if (!getJudge().available || !code.trim()) return null;
  const { withUser } = await import("@/lib/db/core");
  const q = await withUser(userId, (tx) => loadQuestion(tx, questionId));
  const lang = language ?? q?.language;
  if (!q || !lang) return null;
  try {
    checkServerLanguage(q.key, lang);
  } catch {
    return null;
  }
  const cases = scoped(q, "all");
  if (!cases.length) {
    if (q.key.comparison === "checker" || styleOf(q.key) !== "stdio") return null;
    // The judge's own catalog (questions configured on the judge host).
    const r = await getJudge().run({ questionId, code, language: lang });
    return r.status === "judged" ? codingScore(r.passed, r.total, q.mode) : null;
  }
  try {
    const r = await judgeOnServer(questionId, q.key, lang, code, cases);
    const sample = failedSample(q.samples, r.cases);
    return { ...codingScore(r.passed, r.total, q.mode), detail: { verdict: r.verdict, passed: r.passed, total: r.total, by: "server", ...(sample ? { sample } : {}) } };
  } catch {
    return null;
  }
}

export type CaseExecution = { verdict: "OK" | "CE" | "RE" | "TLE" | "OLE" | "NOT_UTF8"; stdout?: string; message?: string; timeMs?: number };

/**
 * Runs an author's reference solution on inputs (no expected answers) and returns what it printed,
 * to generate expected outputs. Limits are the question's, as when judging.
 */
export async function executeOnJudge(language: string, code: string, stdins: string[], limits: { timeLimitMs: number; memoryLimitMb: number }, signal?: AbortSignal): Promise<{ results: CaseExecution[]; source?: "remote" | "local" }> {
  const judge = getJudge();
  if (!judge.available || !judge.execute) throw new ActionFailure("VALIDATION", "判题服务未启用。");
  const { task: t } = task({ ...limits, comparison: "exact" }, language, stdins.map((stdin) => ({ stdin, expected: "" })));
  const r = await judge.execute({ questionId: "authoring", language, code, task: t }, signal);
  if (r.status === "unavailable") throw new ActionFailure("VALIDATION", "判题服务未启用。");
  if (r.status === "error") throw new ActionFailure("ERROR", `运行失败：${r.message}`);
  return { results: r.results, source: r.source };
}

const EXEC_VERDICT: Record<Exclude<CaseExecution["verdict"], "OK">, Verdict> = { CE: "CE", RE: "RE", TLE: "TLE", OLE: "OLE", NOT_UTF8: "WA" };

/**
 * Judging with the question's custom checker on the judge service: the answer runs on every case
 * (/execute, no comparison), then the checker runs once per output that finished, and its verdict
 * decides. Reports the first failing case like /run does.
 */
async function judgeWithChecker(key: CodingKey, language: string, code: string, cases: CodingCase[], signal?: AbortSignal): Promise<ServerRun> {
  const checker = key.checker;
  if (!checker?.code.trim()) throw new ActionFailure("VALIDATION", "这道题选择了自定义判题程序，但程序为空。");
  if (!serverJudgeLanguages().includes(checker.language)) throw new ActionFailure("VALIDATION", "判题服务不支持判题程序的语言。");
  const limits = { timeLimitMs: key.timeLimitMs ?? 2000, memoryLimitMb: key.memoryLimitMb ?? 250 };
  const { runs, source } = await executeCases(language, code, cases.map((c) => c.stdin), limits, signal);
  const verdicts: CaseOutcome[] = runs.map((r) => (r.verdict !== "OK" ? failedRun(r) : { verdict: "AC", output: r.stdout ?? "", ...consoleOf("", r), ...timeOf(r) }));
  const finished = cases.map((c, i) => ({ c, i, out: runs[i] })).filter((x) => x.out.verdict === "OK");
  for (let j = 0; j < finished.length; j += EXECUTE_CHUNK) {
    const batch = finished.slice(j, j + EXECUTE_CHUNK);
    const judged = await executeOnJudge(checker.language, checker.code, batch.map((x) => checkerStdin(x.c, x.out.stdout ?? "")), CHECKER_LIMITS, signal);
    batch.forEach((x, k) => {
      const r = judged.results[k];
      const ran = verdicts[x.i];
      if (r?.verdict !== "OK") return void (verdicts[x.i] = { ...ran, verdict: "WA", message: `判题程序${r?.verdict === "CE" ? "编译失败" : r?.verdict === "TLE" ? "运行超时" : "运行失败"}${r?.message ? `：${tidyMessage(r.message)}` : ""}`.slice(0, 300) });
      const v = checkerVerdict(r.stdout ?? "");
      verdicts[x.i] = v.accepted ? ran : { ...ran, verdict: "WA", message: v.message };
    });
  }
  return { ...summary(verdicts), cases: verdicts, ...(source ? { source } : {}) };
}
