"use client";

import pyodidePackage from "pyodide/package.json";
import { CHECKER_LIMITS, checkerStdin, checkerVerdict, maxTimeouts, outputMatches, programOutput, TIMEOUTS_USED_UP, type Checker, type CodingCase, type OutputRules, type SqlDialect, type Verdict } from "@/lib/coding-task";
import { prepareAnswer } from "@/lib/coding-function";
import { CallProblem } from "@/lib/coding-signature";
import type { CodingLanguage } from "@/lib/question-types";

/**
 * Judges coding answers in the learner's browser (JavaScript, TypeScript, Python; SQL on SQLite or
 * PostgreSQL in its memory) when no judge service runs them. Each run executes in a Web Worker; a run past
 * the time limit is stopped by terminating the worker.
 *
 * `stdout` is what is compared and shown as the output: for a function-style answer, the value it
 * returned (as JSON), with what it logged in `logs`.
 */
export type CaseRun = { verdict: Verdict; stdout: string; stderr: string; logs?: string; message?: string; timeMs: number };
type WorkerReply = { id: number; stdout?: string; stderr?: string; error?: { kind: Verdict; message: string } | null; timeMs?: number; failed?: string; loaded?: boolean; crashed?: boolean };

const PYODIDE_BASE = `/runtimes/pyodide/${pyodidePackage.version}/`;
/** The installed sql.js version (its package.json is not importable; a unit test keeps this in step). */
export const SQLJS_VERSION = "1.17.0";
const SQLJS_BASE = `/runtimes/sqljs/${SQLJS_VERSION}/`;
/** Content hash of the runners (next.config.ts), so browsers can keep them without asking again before every case. */
const VERSION = process.env.ZL_RUNNERS ? `?v=${process.env.ZL_RUNNERS}` : "";
/** The installed PGlite version (a unit test keeps this in step). */
export const PGLITE_VERSION = "0.6.4";
const PGLITE_BASE = `/runtimes/pglite/${PGLITE_VERSION}/`;
type Kind = "js" | "py" | "sql" | "pg";
const WORKERS: Record<Kind, () => Worker> = {
  js: () => new Worker(`/runners/js-runner.js${VERSION}`),
  py: () => new Worker(`/runners/py-runner.js${VERSION}`, { type: "module" }),
  sql: () => new Worker(`/runners/sql-runner.js${VERSION}`),
  pg: () => new Worker(`/runners/pg-runner.js${VERSION}`, { type: "module" }),
};
const kindOf = (language: CodingLanguage, dialect?: SqlDialect): Kind => (language === "python" ? "py" : language === "sql" ? (dialect === "postgres" ? "pg" : "sql") : "js");
const RUNTIME: Record<Kind, string> = { js: "JavaScript", py: "Python", sql: "SQLite", pg: "PostgreSQL" };

/** The learner stopped the run. */
export class RunStopped extends Error {
  constructor() {
    super("已停止运行");
  }
}

/**
 * One worker, one run at a time: runs wait for each other, so a stopped or timed-out one never
 * takes another with it, and waiting does not count toward a time limit. A JavaScript answer gets a
 * new worker for every case (nothing it leaves behind reaches the next); Python and SQLite keep
 * theirs, whose runtime takes long to start, and clean up between runs.
 */
class Runner {
  private worker: Worker | null = null;
  private loaded = false;
  private seq = 0;
  private last: Promise<unknown> = Promise.resolve();
  constructor(private readonly kind: Kind) {}

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.loaded = false;
  }

  /** The runtime, loaded (JavaScript has none to load). Not part of any time limit. */
  load(signal?: AbortSignal): Promise<void> {
    return this.queue(() => this.ensureLoaded(signal));
  }

  /** Resolves with the worker's reply, or null when it ran past `timeoutMs`. */
  run(message: Record<string, unknown>, timeoutMs: number, signal?: AbortSignal): Promise<WorkerReply | null> {
    return this.queue(async () => {
      await this.ensureLoaded(signal);
      const reply = await this.call({ type: "run", ...message }, timeoutMs, signal);
      if (reply?.crashed) this.dispose();
      if (this.kind === "js") {
        // The next case's worker starts while this one's result is compared.
        this.dispose();
        this.worker = WORKERS.js();
      }
      return reply;
    });
  }

  private queue<T>(job: () => Promise<T>): Promise<T> {
    const next = this.last.then(job, job);
    this.last = next.catch(() => {});
    return next;
  }

  private async ensureLoaded(signal?: AbortSignal) {
    if (this.kind === "js" || (this.worker && this.loaded)) return;
    const reply = await this.call({ type: "load" }, 120_000, signal);
    if (!reply?.loaded) {
      this.dispose();
      throw new Error(reply?.failed ?? `${RUNTIME[this.kind]} 运行环境加载超时，请检查网络后重试`);
    }
    this.loaded = true;
  }

  private call(message: Record<string, unknown>, timeoutMs: number, signal?: AbortSignal): Promise<WorkerReply | null> {
    if (signal?.aborted) return Promise.reject(new RunStopped());
    const worker = (this.worker ??= WORKERS[this.kind]());
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const finish = (settle: () => void, stop: boolean) => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
        if (stop) this.dispose();
        settle();
      };
      const timer = setTimeout(() => finish(() => resolve(null), true), timeoutMs);
      const onMessage = (e: MessageEvent<WorkerReply>) => {
        if (e.data.id === id) finish(() => resolve(e.data), false);
      };
      // The runners report what a program does themselves: this is the script failing to load.
      const onError = (e: ErrorEvent) => {
        e.preventDefault();
        finish(() => resolve({ id, failed: "运行环境加载失败，请检查网络后重试" }), true);
      };
      const onAbort = () => finish(() => reject(new RunStopped()), true);
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      signal?.addEventListener("abort", onAbort, { once: true });
      worker.postMessage({ id, base: PYODIDE_BASE, sqlBase: SQLJS_BASE, pgBase: PGLITE_BASE, ...message });
    });
  }
}

/** One runner per runtime for answers, and another for checkers, so the two never share state. */
const runners = new Map<string, Runner>();
function runner(kind: Kind, use: "answer" | "checker" = "answer"): Runner {
  const key = `${use}:${kind}`;
  if (!runners.has(key)) runners.set(key, new Runner(kind));
  return runners.get(key)!;
}

/** Prepares the runtime for a language (Python downloads about 12 MB the first time, SQLite about 1 MB, PostgreSQL about 5 MB). */
export async function prepareRuntime(language: CodingLanguage, signal?: AbortSignal, dialect?: SqlDialect): Promise<void> {
  if (language === "python" || language === "sql") await runner(kindOf(language, dialect)).load(signal);
}

/** What a run says while its runtime gets ready. */
export const preparingText = (language: string, dialect?: SqlDialect) => (language === "python" ? "正在准备 Python 运行环境…" : language === "sql" ? `正在准备 ${dialect === "postgres" ? "PostgreSQL" : "SQLite"} 沙箱…` : "正在运行…");

const STATIC_MODULE = /^[ \t]*(?:import(?:\s+[\w{*"']|\s*[{*"'])|export(?:\s+[\w{*]|\s*[{*]))/m;

/**
 * TypeScript and ES module syntax → CommonJS JavaScript, or a compile error with its place. As in
 * Node, only ES modules are strict: a plain script keeps its own `this` and implicit globals.
 */
export async function compileScript(language: CodingLanguage, code: string): Promise<{ code: string; esm: boolean } | { error: string }> {
  const { transform } = await import("sucrase");
  const esm = STATIC_MODULE.test(code);
  const imports = esm || /\bimport\s*\(/.test(code);
  try {
    const out = transform(code, { transforms: [...(language === "typescript" ? (["typescript"] as const) : []), ...(imports ? (["imports"] as const) : [])], disableESTransforms: true }).code;
    return { code: imports && !esm ? out.replace(/^"use strict";/, "") : out, esm };
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    const at = /^([\s\S]*?)\s*\((\d+):(\d+)\)$/.exec(text);
    return { error: at ? `SyntaxError: ${at[1]}（第 ${at[2]} 行第 ${at[3]} 列）` : text };
  }
}

/** Once the first cases all run out of time the answer is not going to finish: the rest are not run. */
const TIMEOUTS_TO_STOP = 3;

export type RunOptions = OutputRules & {
  timeLimitMs?: number;
  checker?: Checker;
  /** false: only run (custom input, generating expected outputs): every finished run is AC. */
  judge?: boolean;
  onProgress?: (done: number) => void;
  /** Stops the run (rejects with RunStopped). */
  signal?: AbortSignal;
};

/**
 * Runs `code` on each case and compares the output. Stops after a compile error (every case
 * gets CE). `timeLimitMs` is the question's limit; browsers get a little more time than the
 * judge service because the first run also warms up the engine.
 */
export async function runInBrowser(language: CodingLanguage, code: string, cases: CodingCase[], options: RunOptions = {}): Promise<CaseRun[]> {
  const asked = options.timeLimitMs ?? 2000;
  const limit = asked * 2 + 1000;
  const judging = options.judge !== false;
  const style = options.style ?? "stdio";
  const { signal } = options;
  let source = code;
  let esm = false;
  if (language === "javascript" || language === "typescript") {
    const compiled = await compileScript(language, code);
    if ("error" in compiled) return cases.map(() => ({ verdict: "CE" as const, stdout: "", stderr: "", message: compiled.error, timeMs: 0 }));
    ({ code: source, esm } = compiled);
  } else if (language === "python" || language === "sql") {
    await prepareRuntime(language, signal, options.sqlDialect);
  } else {
    throw new Error(`浏览器中不能运行 ${language}`);
  }
  // Errors name lines of the learner's code, not of the harness after it.
  const own = source.split("\n").length;
  const answer = prepareAnswer(language, source, options, "browser");
  source = answer.code;
  // In Python the signature's definitions take a line before the learner's first.
  const lines = own + (language === "python" && options.signature && style === "function" ? 1 : 0);
  const checker = judging && options.comparison === "checker" && style === "stdio" ? await prepareChecker(options.checker, signal) : null;
  const results: CaseRun[] = [];
  let timeouts = 0;
  for (const c of cases) {
    let stdin: string;
    try {
      stdin = answer.input(c.stdin);
    } catch (e) {
      if (!(e instanceof CallProblem)) throw e;
      results.push({ verdict: "RE", stdout: "", stderr: "", message: `调用无效：${e.message}`, timeMs: 0 });
      continue;
    }
    const t0 = performance.now();
    const reply = await runner(kindOf(language, options.sqlDialect)).run({ code: source, stdin, lines, esm }, limit, signal);
    if (!reply) {
      results.push({ verdict: "TLE", stdout: "", stderr: "", message: `超过时间限制（${asked / 1000} 秒，浏览器中放宽到 ${limit / 1000} 秒），已停止`, timeMs: Math.round(performance.now() - t0) });
      timeouts++;
      const why = timeouts === TIMEOUTS_TO_STOP && results.length === timeouts ? `前 ${TIMEOUTS_TO_STOP} 个用例都超时，没有再运行这个用例` : timeouts >= maxTimeouts(limit) ? TIMEOUTS_USED_UP : null;
      if (why) while (results.length < cases.length) results.push({ verdict: "TLE", stdout: "", stderr: "", message: why, timeMs: 0 });
    } else if (reply.failed) {
      throw new Error(reply.failed);
    } else {
      const shown = programOutput(reply.stdout ?? "", style);
      const stdout = shown.output;
      let verdict: Verdict;
      let message = reply.error ? answer.message(reply.error.message) : undefined;
      if (reply.error) verdict = reply.error.kind;
      else if (!shown.returned) [verdict, message] = ["RE", "函数没有返回结果：程序在调用结束前退出了"];
      else if (!judging) verdict = "AC";
      else if (checker) {
        const judged = await checker.check(c, stdout);
        verdict = judged.accepted ? "AC" : "WA";
        message = judged.message;
      } else verdict = outputMatches(stdout, c.expected, options) ? "AC" : "WA";
      // What the answer logged: before a function's value, and on standard error.
      const logs = [shown.logs, style === "sql" ? "" : (reply.stderr ?? "")].filter((l) => l.trim()).join("\n");
      results.push({ verdict, stdout, stderr: reply.stderr ?? "", ...(logs ? { logs } : {}), message, timeMs: reply.timeMs ?? 0 });
      // A compile error is the same for every input.
      if (verdict === "CE") {
        while (results.length < cases.length) results.push({ ...results[results.length - 1] });
      }
    }
    options.onProgress?.(results.length);
    if (results.length >= cases.length) break;
  }
  return results;
}

/**
 * The question's custom checker, ready to judge one output (see checkerStdin / checkerVerdict).
 * A checker that fails to compile, crashes or runs too long rejects the output with a message
 * saying so: the fault is the question's, so the message names the checker.
 */
export async function prepareChecker(checker: Checker | undefined, signal?: AbortSignal): Promise<{ check: (c: CodingCase, output: string) => Promise<{ accepted: boolean; message?: string }> }> {
  const refuse = (message: string) => ({ check: async () => ({ accepted: false, message }) });
  if (!checker?.code.trim()) return refuse("这道题设置了自定义判题程序，但程序为空");
  let source = checker.code;
  let esm = false;
  if (checker.language === "javascript") {
    const compiled = await compileScript("javascript", checker.code);
    if ("error" in compiled) return refuse(`判题程序编译失败：${compiled.error}`);
    ({ code: source, esm } = compiled);
  }
  const own = runner(checker.language === "python" ? "py" : "js", "checker");
  try {
    await own.load(signal);
  } catch (e) {
    if (e instanceof RunStopped) throw e;
    return refuse("判题程序的 Python 运行环境加载失败");
  }
  return {
    async check(c, output) {
      const reply = await own.run({ code: source, stdin: checkerStdin(c, output), esm }, CHECKER_LIMITS.timeLimitMs, signal);
      if (!reply) return { accepted: false, message: "判题程序运行超时" };
      if (reply.failed || reply.error) return { accepted: false, message: `判题程序出错：${reply.failed ?? reply.error?.message ?? ""}`.slice(0, 300) };
      return checkerVerdict(reply.stdout ?? "");
    },
  };
}

/** The overall verdict of a run: the first failing case, as the judge service reports it. */
export function summarize(runs: { verdict: Verdict }[]): { verdict: Verdict; passed: number; total: number } {
  const passed = runs.filter((r) => r.verdict === "AC").length;
  return { verdict: runs.find((r) => r.verdict !== "AC")?.verdict ?? "AC", passed, total: runs.length };
}
