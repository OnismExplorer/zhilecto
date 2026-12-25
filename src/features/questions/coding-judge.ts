import "server-only";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Tx } from "@/lib/db/core";
import type { CodingKey } from "@/lib/question-types";
import type { CodingCase, CodingStyle, Verdict } from "@/lib/coding-task";
import { problemSchema, restOfCases } from "../../../services/judge/contracts";
import { taskHash } from "../../../services/judge/task-hash";
import { CHECKER_LIMITS, checkerStdin, checkerVerdict, codingScore, maxTimeouts, nextInputs, outputMatches, practiceCaseCount, practiceCases, programOutput, TIMEOUTS_USED_UP } from "@/lib/coding-task";
import { functionLanguagesNote, prepareAnswer, supportsFunctionStyle } from "@/lib/coding-function";
import { MYSQL } from "@/lib/coding-languages";
import { CallProblem } from "@/lib/coding-signature";
import { getJudge } from "@/lib/judge";
import { judgeWatcher, type JudgeProgress } from "@/lib/judge/progress";
import { ActionFailure } from "@/lib/action-failure";

// CE IDs are operator-configurable; the Docker executor uses only the language keys.
const DEFAULT_IDS: Record<string, number> = { javascript: 63, typescript: 74, python: 71, java: 62, go: 60, cpp: 54, c: 50, rust: 73, shell: 46, [MYSQL]: 1 };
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
  if (style === "sql" || q.language === "sql") throw new ActionFailure("VALIDATION", "SQL 题不支持 AI 编程评测。");
  if (style === "function" && !supportsFunctionStyle(q.language, q.key.signature)) throw new ActionFailure("VALIDATION", functionLanguagesNote(q.key.signature));
  const { taskHash: base } = task(q.key, q.language, cases);
  const checker = q.key.comparison === "checker" && style === "stdio" ? q.key.checker : undefined;
  const hash = style === "stdio" && !checker ? base : createHash("sha256").update(JSON.stringify([base, style, checker?.language, checker?.code, ...(q.key.signature ? [q.key.signature] : [])])).digest("hex");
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

/** How many test cases each coding question has (samples and hidden), counted by the database: a question can hold megabytes of them. An archived question has none to judge on, unless `archived` asks for them. */
export async function questionCaseTotals(tx: Tx, questionIds: string[], { archived = false } = {}): Promise<Map<string, number>> {
  if (!questionIds.length) return new Map();
  const count = tx.byDialect({
    postgres: "jsonb_array_length(judge_cases) + COALESCE(jsonb_array_length(answer_key->'samples'), 0)",
    sqlite: "json_array_length(judge_cases) + COALESCE(json_array_length(answer_key, '$.samples'), 0)",
    mysql: "JSON_LENGTH(judge_cases) + COALESCE(JSON_LENGTH(answer_key, '$.samples'), 0)",
  });
  const rows = await tx<{ id: string; n: number }[]>`SELECT id, ${count} AS n FROM questions WHERE ${tx.owner()} AND id IN ${tx.in(questionIds)} AND type = 'coding'${archived ? tx`` : tx` AND archived_at IS NULL`}`;
  return new Map(rows.map((r) => [r.id, Number(r.n)]));
}

/** Number of test cases a submission is judged on (practice: the first 60 %). */
export async function questionCaseCount(tx: Tx, questionId: string, scope: CaseScope = "all") {
  const total = (await questionCaseTotals(tx, [questionId])).get(questionId) ?? 0;
  return scope === "practice" ? practiceCaseCount(total) : total;
}

/** The test cases (public samples first) a practice submission is judged on, for judging it in the learner's own browser. */
export async function questionPracticeCases(tx: Tx, questionId: string): Promise<CodingCase[]> {
  const q = await loadQuestion(tx, questionId);
  return q ? scoped(q, "practice") : [];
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

/** What the judge service calls the language of an answer: SQL for MySQL has a name of its own. */
const wireLanguage = (language: string) => (language === "sql" ? MYSQL : language);

/** Whether the judge service runs answers in `language` to this question (SQL only for MySQL: the other databases run in the browser). */
function checkServerLanguage(key: CodingKey, language: string) {
  if ((styleOf(key) === "sql") !== (language === "sql")) throw new ActionFailure("VALIDATION", styleOf(key) === "sql" ? "这道题要用 SQL 作答。" : "这道题不能用 SQL 作答。");
  if (language === "sql" && key.sqlDialect !== "mysql") throw new ActionFailure("VALIDATION", "SQLite 和 PostgreSQL 题只在浏览器的沙箱数据库中运行，不会发送到服务器。");
  if (styleOf(key) === "function" && !supportsFunctionStyle(language, key.signature)) throw new ActionFailure("VALIDATION", functionLanguagesNote(key.signature));
  if (language === "sql" && !serverJudgeLanguages().includes(MYSQL)) throw new ActionFailure("VALIDATION", "判题服务没有启用 MySQL。");
  if (!serverJudgeLanguages().includes(wireLanguage(language))) throw new ActionFailure("VALIDATION", "判题服务不支持这种语言。");
}

/** A judge service without /execute (it judges only on /run): its answer names no outputs. */
const inlineUnsupported = (e: unknown) => e instanceof ActionFailure && /JUDGE_ALLOW_INLINE_TASKS|判题服务未启用/.test(e.message) && !!getJudge().available;

/** What a compiler or program said, without the sandbox's paths and the frames of the runtime and the function harness. */
export function tidyMessage(text: string): string {
  return text
    // Python: the harness's frames, from the module level to the call of the case.
    .replace(/( *File "[^"]*", line \d+, in <module>\n(?: .*\n)*?)?(?: *File "[^"]*", line \d+, in __zl_main\n(?: {4}.*\n)*)+(?: *File "<case>".*\n(?: {4}.*\n)*)?(?: *File "[^"]*", line \d+, in __zl_typed\n(?: {4}.*\n)*)*/g, "")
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
const failedRun = (r: CaseExecution, own = (message: string) => message): CaseOutcome => ({
  verdict: EXEC_VERDICT[r.verdict as keyof typeof EXEC_VERDICT],
  ...(r.verdict === "NOT_UTF8" ? { message: "输出不是文本" } : r.message ? { message: tidyMessage(own(r.message)) } : {}),
  ...timeOf(r),
});

/** The outcome of a run that finished, as a learner sees it; `returned` false: the call never came back. */
function finished(r: CaseExecution, style: CodingStyle, own: (message: string) => string): { output: string; returned: boolean; extra: Pick<CaseOutcome, "logs" | "timeMs"> } {
  const shown = programOutput(r.stdout ?? "", style);
  // A query logs nothing: the service only names its columns there.
  return { output: shown.output, returned: shown.returned, extra: { ...(style === "sql" ? {} : consoleOf(shown.logs, { ...r, ...(r.message ? { message: own(r.message) } : {}) })), ...timeOf(r) } };
}
const NOT_RETURNED = "函数没有返回结果：程序在调用结束前退出了";

/** The learner's code as the program the judge service runs, and what it reads for each case. */
function prepared(key: CodingKey, language: string, code: string, stdins: string[]) {
  const answer = prepareAnswer(language, code, key, "server");
  try {
    return { language: wireLanguage(language), program: answer.code, inputs: stdins.map(answer.input), own: answer.message };
  } catch (e) {
    throw e instanceof CallProblem ? new ActionFailure("VALIDATION", `调用无效：${e.message}`) : e;
  }
}

/** How long one request to the judge service goes on starting cases (the first one shorter, for an early sign of progress). */
const BUDGET_MS = { first: 4000, next: 10_000 };
/** One submission may take this long altogether. */
const RUN_LIMIT_MS = 10 * 60_000;

/**
 * Runs `code` on every input, as many per request as the judge service gets to in a few seconds,
 * telling whoever waits how far it is. Stops when the rest cannot differ (see restOfCases), or when
 * the runs that hit the time limit used up what a submission may spend on them.
 */
async function executeCases(language: string, code: string, stdins: string[], limits: { timeLimitMs: number; memoryLimitMb: number }, stop?: AbortSignal, stage?: JudgeProgress["stage"]): Promise<{ runs: CaseExecution[]; source?: "remote" | "local" }> {
  const watcher = judgeWatcher();
  const signal = stop && watcher?.signal ? AbortSignal.any([stop, watcher.signal]) : (stop ?? watcher?.signal);
  const report = (p: Partial<JudgeProgress> = {}) => watcher?.report({ done: runs.length, total: stdins.length, ...(stage ? { stage } : {}), ...p });
  const runs: CaseExecution[] = [];
  const started = Date.now();
  let source: "remote" | "local" | undefined;
  let timeouts = 0;
  report();
  while (runs.length < stdins.length) {
    if (Date.now() - started > RUN_LIMIT_MS) throw new ActionFailure("ERROR", `判题超过 ${RUN_LIMIT_MS / 60_000} 分钟还没有完成（${runs.length} / ${stdins.length}），已停止。可以减少用例，或降低时间限制。`);
    const part = await executeOnJudge(language, code, nextInputs(stdins, runs.length), limits, signal, runs.length ? BUDGET_MS.next : BUDGET_MS.first, () => report({ stage: "queue" }));
    source = part.source;
    runs.push(...part.results);
    timeouts += part.results.filter((r) => r.verdict === "TLE").length;
    const rest = restOfCases(runs) ?? (timeouts >= maxTimeouts(limits.timeLimitMs) ? { verdict: "TLE" as const, message: TIMEOUTS_USED_UP } : null);
    if (rest) while (runs.length < stdins.length) runs.push(rest);
    report();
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
  const { language: wire, program, inputs, own } = prepared(key, language, code, cases.map((c) => c.stdin));
  const judge = getJudge();
  if (judge.execute) {
    try {
      const limits = { timeLimitMs: key.timeLimitMs ?? 2000, memoryLimitMb: key.memoryLimitMb ?? 250 };
      const { runs, source } = await executeCases(wire, program, inputs, limits, signal);
      const outcomes = cases.map((c, i): CaseOutcome => {
        const r = runs[i];
        if (r.verdict !== "OK") return failedRun(r, own);
        const { output, returned, extra } = finished(r, style, own);
        if (!returned) return { verdict: "RE", message: NOT_RETURNED, ...extra };
        return { verdict: outputMatches(output, c.expected, key) ? "AC" : "WA", output, ...extra };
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

/** A practice submission's result as the page shows it. */
export type PracticeRun = {
  verdict: Verdict;
  passed: number;
  total: number;
  /** One per case. What a case printed is kept for the public samples and the first case that failed. */
  cases?: CaseOutcome[];
  /** The first case that failed, when it is a hidden one: practice shows its input and expected output. */
  stuck?: { index: number; input: string; expected: string };
};

/** Judges a practice submission (the first 60 % of the cases) and keeps what the page shows of it. */
export async function judgePractice(userId: string, questionId: string, language: string, code: string): Promise<PracticeRun> {
  const { withUser } = await import("@/lib/db/core");
  const q = await withUser(userId, (tx) => loadQuestion(tx, questionId));
  if (!q) throw new ActionFailure("NOT_FOUND", "题目不存在或已归档。");
  checkServerLanguage(q.key, language);
  const cases = scoped(q, "practice");
  if (!cases.length) throw new ActionFailure("VALIDATION", "这道题没有测试用例，无法判题。");
  const run = await judgeOnServer(questionId, q.key, language, code, cases);
  const { verdict, passed, total } = run;
  if (!run.cases) return { verdict, passed, total };
  const failed = run.cases.findIndex((c) => c.verdict !== "AC");
  return {
    verdict, passed, total,
    cases: run.cases.map((c, i) => (i < q.samples.length || i === failed ? c : { verdict: c.verdict, ...(c.timeMs === undefined ? {} : { timeMs: c.timeMs }) })),
    ...(failed >= q.samples.length ? { stuck: { index: failed, input: cases[failed].stdin, expected: cases[failed].expected } } : {}),
  };
}

/** Runs code once on an input of the learner's own (no expected output): what it printed, or why it stopped. */
export async function runCustomOnJudge(userId: string, questionId: string, language: string, code: string, stdin: string): Promise<{ verdict: Verdict; output: string; logs?: string; message?: string; timeMs?: number }> {
  const { withUser } = await import("@/lib/db/core");
  const q = await withUser(userId, (tx) => loadQuestion(tx, questionId));
  if (!q) throw new ActionFailure("NOT_FOUND", "题目不存在或已归档。");
  checkServerLanguage(q.key, language);
  const style = styleOf(q.key);
  const { language: wire, program, inputs, own } = prepared(q.key, language, code, [stdin]);
  const [r] = (await executeOnJudge(wire, program, inputs, { timeLimitMs: q.key.timeLimitMs ?? 2000, memoryLimitMb: q.key.memoryLimitMb ?? 250 })).results;
  if (!r) return { verdict: "RE", output: "" };
  if (r.verdict !== "OK") return { output: "", ...failedRun(r, own) };
  const { output, returned, extra } = finished(r, style, own);
  if (!returned) return { verdict: "RE", output: "", message: NOT_RETURNED, ...extra };
  return { verdict: "AC", output, ...extra };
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

/** How long to wait for a judge service that is running as many submissions as it can. */
const QUEUE_MS = 90_000;

/**
 * Runs code on inputs (no expected answers) and returns what it printed: to judge an answer, or to
 * generate expected outputs from an author's reference solution. Limits are the question's. With a
 * budget only the first inputs may have been run (at least one). A busy service is asked again for a while.
 */
export async function executeOnJudge(language: string, code: string, stdins: string[], limits: { timeLimitMs: number; memoryLimitMb: number }, signal?: AbortSignal, budgetMs?: number, onQueue?: () => void): Promise<{ results: CaseExecution[]; source?: "remote" | "local" }> {
  const judge = getJudge();
  if (!judge.available || !judge.execute) throw new ActionFailure("VALIDATION", "判题服务未启用。");
  const { task: t } = task({ ...limits, comparison: "exact" }, language, stdins.map((stdin) => ({ stdin, expected: "" })));
  const stopped = () => {
    if (signal?.aborted) throw new ActionFailure("ERROR", "判题已停止。");
  };
  const waiting = Date.now();
  let r: Awaited<ReturnType<NonNullable<typeof judge.execute>>>;
  for (let pause = 400; ; pause = Math.min(3000, pause * 1.5)) {
    stopped();
    r = await judge.execute({ questionId: "authoring", language, code, task: t, ...(budgetMs ? { budgetMs } : {}) }, signal);
    stopped();
    if (r.status !== "error" || !r.busy || Date.now() - waiting > QUEUE_MS) break;
    onQueue?.();
    await delay(pause * (0.75 + Math.random() / 2), undefined, { signal }).catch(() => {});
  }
  if (r.status === "unavailable") throw new ActionFailure("VALIDATION", "判题服务未启用。");
  if (r.status === "error") throw new ActionFailure("ERROR", r.busy ? "判题服务正忙，请稍后重试。" : `运行失败：${r.message}`);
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
  if (finished.length) {
    const judged = await executeCases(checker.language, checker.code, finished.map((x) => checkerStdin(x.c, x.out.stdout ?? "")), CHECKER_LIMITS, signal, "check");
    finished.forEach((x, k) => {
      const r = judged.runs[k];
      const ran = verdicts[x.i];
      if (r.verdict !== "OK") return void (verdicts[x.i] = { ...ran, verdict: "WA", message: `判题程序${r.verdict === "CE" ? "编译失败" : r.verdict === "TLE" ? "运行超时" : "运行失败"}${r.message ? `：${tidyMessage(r.message)}` : ""}`.slice(0, 300) });
      const v = checkerVerdict(r.stdout ?? "");
      verdicts[x.i] = v.accepted ? ran : { ...ran, verdict: "WA", message: v.message };
    });
  }
  return { ...summary(verdicts), cases: verdicts, ...(source ? { source } : {}) };
}
