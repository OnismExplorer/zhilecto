"use client";

import pyodidePackage from "pyodide/package.json";
import { CHECKER_LIMITS, checkerStdin, checkerVerdict, outputMatches, programOutput, type Checker, type CodingCase, type CodingStyle, type Comparison, type Verdict } from "@/lib/coding-task";
import { withFunctionHarness } from "@/lib/coding-function";
import type { CodingLanguage } from "@/lib/question-types";

/**
 * Judges coding answers in the learner's browser (JavaScript, TypeScript, Python; SQL on an
 * in-memory SQLite) when no judge service runs them. Each run executes in a Web Worker; a run past
 * the time limit is stopped by terminating the worker.
 *
 * `stdout` is what is compared and shown as the output: for a function-style answer, the value it
 * returned (as JSON), with what it logged in `logs`.
 */
export type CaseRun = { verdict: Verdict; stdout: string; stderr: string; logs?: string; message?: string; timeMs: number };
type WorkerReply = { id: number; stdout?: string; stderr?: string; error?: { kind: Verdict; message: string } | null; timeMs?: number; failed?: string; loaded?: boolean };

const PYODIDE_BASE = `/runtimes/pyodide/${pyodidePackage.version}/`;
/** The installed sql.js version (its package.json is not importable; a unit test keeps this in step). */
export const SQLJS_VERSION = "1.17.0";
const SQLJS_BASE = `/runtimes/sqljs/${SQLJS_VERSION}/`;
type Kind = "js" | "py" | "sql";
const WORKERS: Record<Kind, () => Worker> = {
  js: () => new Worker("/runners/js-runner.js"),
  py: () => new Worker("/runners/py-runner.js", { type: "module" }),
  sql: () => new Worker("/runners/sql-runner.js"),
};
const kindOf = (language: CodingLanguage): Kind => (language === "python" ? "py" : language === "sql" ? "sql" : "js");

class Runner {
  private worker: Worker | null = null;
  private seq = 0;
  constructor(private readonly kind: Kind) {}

  private spawn() {
    this.worker ??= WORKERS[this.kind]();
    return this.worker;
  }

  /** Resolves with the worker's reply, or null when it ran past `timeoutMs` (the worker is replaced). */
  call(message: Record<string, unknown>, timeoutMs: number): Promise<WorkerReply | null> {
    const worker = this.spawn();
    const id = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        worker.removeEventListener("message", onMessage);
        worker.terminate();
        if (this.worker === worker) this.worker = null;
        resolve(null);
      }, timeoutMs);
      const onMessage = (e: MessageEvent<WorkerReply>) => {
        if (e.data.id !== id) return;
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        resolve(e.data);
      };
      worker.addEventListener("message", onMessage);
      worker.postMessage({ id, base: PYODIDE_BASE, sqlBase: SQLJS_BASE, ...message });
    });
  }
}

const runners: Partial<Record<Kind, Runner>> = {};
const runner = (kind: Kind) => (runners[kind] ??= new Runner(kind));

/** Prepares the runtime for a language (Python downloads about 12 MB the first time, SQLite about 1 MB). */
export async function prepareRuntime(language: CodingLanguage): Promise<void> {
  if (language !== "python" && language !== "sql") return;
  const reply = await runner(kindOf(language)).call({ type: "load" }, 120_000);
  if (!reply?.loaded) throw new Error(reply?.failed ?? `${language === "sql" ? "SQLite" : "Python"} 运行环境加载超时`);
}

/** TypeScript and ES module syntax → CommonJS JavaScript, or a compile error. */
async function compileScript(language: CodingLanguage, code: string): Promise<{ code: string } | { error: string }> {
  const { transform } = await import("sucrase");
  try {
    return { code: transform(code, { transforms: language === "typescript" ? ["typescript", "imports"] : ["imports"], disableESTransforms: true }).code };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Runs `code` on each case and compares the output. Stops after a compile error (every case
 * gets CE). `timeLimitMs` is the question's limit; browsers get a little more time than the
 * judge service because the first run also warms up the engine.
 */
export type RunOptions = {
  timeLimitMs?: number;
  comparison?: Comparison;
  checker?: Checker;
  style?: CodingStyle;
  sqlOrdered?: boolean;
  /** false: only run (custom input, generating expected outputs): every finished run is AC. */
  judge?: boolean;
  onProgress?: (done: number) => void;
};

export async function runInBrowser(language: CodingLanguage, code: string, cases: CodingCase[], options: RunOptions = {}): Promise<CaseRun[]> {
  const limit = (options.timeLimitMs ?? 2000) * 2 + 1000;
  const judging = options.judge !== false;
  const style = options.style ?? "stdio";
  const check = judging && options.comparison === "checker" && style === "stdio" ? await prepareChecker(options.checker) : null;
  let source = code;
  if (language === "javascript" || language === "typescript") {
    const compiled = await compileScript(language, code);
    if ("error" in compiled) return cases.map(() => ({ verdict: "CE" as const, stdout: "", stderr: compiled.error, message: compiled.error, timeMs: 0 }));
    source = compiled.code;
  } else if (language === "python" || language === "sql") {
    await prepareRuntime(language);
  } else {
    throw new Error(`浏览器中不能运行 ${language}`);
  }
  if (style === "function") source = withFunctionHarness(language, source, "browser");
  const results: CaseRun[] = [];
  for (const c of cases) {
    const t0 = performance.now();
    const reply = await runner(kindOf(language)).call({ type: "run", code: source, stdin: c.stdin }, limit);
    if (!reply) {
      results.push({ verdict: "TLE", stdout: "", stderr: "", message: `运行超过 ${Math.round(limit / 1000)} 秒，已停止`, timeMs: Math.round(performance.now() - t0) });
    } else if (reply.failed) {
      throw new Error(reply.failed);
    } else {
      const shown = programOutput(reply.stdout ?? "", style);
      const stdout = shown.output;
      let verdict: Verdict;
      let message = reply.error?.message;
      if (reply.error) verdict = reply.error.kind;
      else if (!shown.returned) [verdict, message] = ["RE", "函数没有返回结果：程序在调用结束前退出了"];
      else if (!judging) verdict = "AC";
      else if (check) {
        const judged = await check(c, stdout);
        verdict = judged.accepted ? "AC" : "WA";
        message = judged.message;
      } else verdict = outputMatches(stdout, c.expected, { style, comparison: options.comparison, sqlOrdered: options.sqlOrdered }) ? "AC" : "WA";
      const logs = [shown.logs, style === "function" ? (reply.stderr ?? "") : ""].filter((l) => l.trim()).join("\n");
      results.push({ verdict, stdout, stderr: reply.stderr ?? "", ...(logs ? { logs } : {}), message, timeMs: reply.timeMs ?? 0 });
      // A compile error is the same for every input.
      if (verdict === "CE") {
        while (results.length < cases.length) results.push({ ...results[results.length - 1] });
        break;
      }
    }
    options.onProgress?.(results.length);
  }
  return results;
}

/**
 * The question's custom checker, ready to judge one output (see checkerStdin / checkerVerdict).
 * A checker that fails to compile, crashes or runs too long rejects the output with a message
 * saying so: the fault is the question's, so the message names the checker.
 */
async function prepareChecker(checker: Checker | undefined): Promise<(c: CodingCase, output: string) => Promise<{ accepted: boolean; message?: string }>> {
  if (!checker?.code.trim()) return async () => ({ accepted: false, message: "这道题设置了自定义判题程序，但程序为空" });
  let source = checker.code;
  if (checker.language === "javascript") {
    const compiled = await compileScript("javascript", checker.code);
    if ("error" in compiled) return async () => ({ accepted: false, message: `判题程序编译失败：${compiled.error}` });
    source = compiled.code;
  }
  // Its own worker, so it never shares state with the answer being judged.
  const own = new Runner(checker.language === "python" ? "py" : "js");
  if (checker.language === "python") {
    const loaded = await own.call({ type: "load" }, 120_000);
    if (!loaded?.loaded) return async () => ({ accepted: false, message: "判题程序的 Python 运行环境加载失败" });
  }
  return async (c, output) => {
    const reply = await own.call({ type: "run", code: source, stdin: checkerStdin(c, output) }, CHECKER_LIMITS.timeLimitMs);
    if (!reply) return { accepted: false, message: "判题程序运行超时" };
    if (reply.failed || reply.error) return { accepted: false, message: `判题程序出错：${reply.failed ?? reply.error?.message ?? ""}`.slice(0, 300) };
    return checkerVerdict(reply.stdout ?? "");
  };
}

/** The overall verdict of a run: the first failing case, as the judge service reports it. */
export function summarize(runs: { verdict: Verdict }[]): { verdict: Verdict; passed: number; total: number } {
  const passed = runs.filter((r) => r.verdict === "AC").length;
  return { verdict: runs.find((r) => r.verdict !== "AC")?.verdict ?? "AC", passed, total: runs.length };
}
