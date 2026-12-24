import { BROWSER_LANGUAGES } from "@/lib/coding-languages";
import { withFunctionHarness } from "@/lib/coding-function";
import { CODING_LIMITS, maxTimeouts, nextInputs, outputMatches, programOutput, TIMEOUTS_USED_UP, VERDICT_LABEL, type Checker, type CodingStyle, type OutputRules } from "@/lib/coding-task";
import { seedsFrom, seedStdin } from "@/lib/random-tests";
import type { CodingLanguage } from "@/lib/question-types";
import { callAction } from "@/lib/result";
import { executeCasesAction } from "./actions";

/** What one run of a program came to: its output, or why there is none (`label`, `message`). */
export type ProgramRun = { ok: boolean; output: string; label: string; message?: string; /** Not run at all: the ones before it ran out of time. */ skipped?: boolean };
export type Runtime = "browser" | "server";
export type Program = { language: CodingLanguage; code: string };

export const EXEC_LABEL = { CE: VERDICT_LABEL.CE, RE: VERDICT_LABEL.RE, TLE: VERDICT_LABEL.TLE, OLE: VERDICT_LABEL.OLE, NOT_UTF8: "非文本输出" } as const;

export type ProgramOptions = {
  runtime: Runtime;
  style?: CodingStyle;
  sqlOrdered?: boolean;
  timeLimitMs: number;
  memoryLimitMb: number;
  signal: AbortSignal;
  onProgress?: (p: { done: number; loading: boolean }) => void;
};

/**
 * Runs a program on inputs and returns what it printed for each: in this browser (the workers that
 * judge answers) or on the judge service. For authors: nothing is compared or recorded. Rejects
 * when the program could not be run at all, or `signal` ended it.
 */
export async function runProgram(program: Program, stdins: string[], o: ProgramOptions): Promise<ProgramRun[]> {
  const { language, code } = program;
  const style = o.style ?? "stdio";
  if (o.runtime === "browser") {
    const { prepareRuntime, runInBrowser } = await import("@/components/code/browser-runner");
    o.onProgress?.({ done: 0, loading: language === "python" || language === "sql" });
    await prepareRuntime(language, o.signal);
    o.onProgress?.({ done: 0, loading: false });
    const runs = await runInBrowser(language, code, stdins.map((stdin) => ({ stdin, expected: "" })), { timeLimitMs: o.timeLimitMs, style, sqlOrdered: o.sqlOrdered, judge: false, signal: o.signal, onProgress: (done) => o.onProgress?.({ done, loading: false }) });
    return runs.map((r) => ({ ok: r.verdict === "AC", output: r.stdout, label: VERDICT_LABEL[r.verdict], message: r.message, ...(r.verdict === "TLE" && !r.timeMs ? { skipped: true } : {}) }));
  }
  const out: ProgramRun[] = [];
  const source = style === "function" ? withFunctionHarness(language, code, "server") : code;
  let timeouts = 0;
  // The service answers with as many as it got to in a few seconds, and is asked again for the rest.
  while (out.length < stdins.length) {
    const res = await callAction(() => executeCasesAction({ language, code: source, stdins: nextInputs(stdins, out.length), timeLimitMs: o.timeLimitMs, memoryLimitMb: o.memoryLimitMb }));
    o.signal.throwIfAborted();
    if (!res.ok) throw new Error(res.message);
    for (const r of res.data.results) {
      const shown = programOutput(r.stdout ?? "", style);
      if (r.verdict === "TLE") timeouts++;
      const ok = r.verdict === "OK" && shown.returned;
      out.push({ ok, output: ok ? shown.output : "", label: ok ? "" : r.verdict === "OK" ? VERDICT_LABEL.RE : EXEC_LABEL[r.verdict], ...(ok ? {} : { message: r.verdict === "OK" ? "函数没有返回结果" : r.message || EXEC_LABEL[r.verdict] }) });
    }
    // The rest cannot differ, or is not worth waiting for.
    const last = out[out.length - 1];
    const stop = out[0].label === EXEC_LABEL.CE ? out[0].message : timeouts >= 3 && timeouts === out.length ? "前面的用例都超时，没有再运行这个用例" : timeouts >= maxTimeouts(o.timeLimitMs) ? TIMEOUTS_USED_UP : null;
    if (stop) while (out.length < stdins.length) out.push({ ...last, message: stop, skipped: true });
    o.onProgress?.({ done: out.length, loading: false });
  }
  return out;
}

/**
 * Where a program in this language runs: on the judge service when it knows the language (as
 * answers are judged), otherwise in this browser; null when neither can. SQL never leaves the browser.
 */
export function runtimeFor(language: string, judgeLanguages: readonly string[]): Runtime | null {
  if (language !== "sql" && judgeLanguages.includes(language)) return "server";
  return (BROWSER_LANGUAGES as readonly string[]).includes(language) ? "browser" : null;
}

/** Rounds of one batch: a few at first (a mistake in a program shows at once), then more at a time. */
const BATCHES = [5, 20, 50];

/** A program that prints nothing whatever it reads is not finished yet (a query may well find no rows). */
export const printsNothing = (runs: ProgramRun[], style: CodingStyle = "stdio") => style === "stdio" && runs.length > 0 && runs.every((r) => r.ok && !r.output.trim());
export const NO_OUTPUT = { label: "没有输出", message: "它对每组数据都没有打印任何内容，请检查代码" } as const;

export type StressEnd =
  | { kind: "same"; /** Inputs both programs answered alike. */ compared: number; repeated: number }
  /** An input the program under test gets wrong: another output, or no output at all (`label`). */
  | { kind: "found"; compared: number; seed: number; input: string; expected: string; actual: string; label: string; message?: string }
  /** A program the test relies on did not work, so nothing can be said about the one under test. */
  | { kind: "broken"; who: "generator" | "reference"; seed: number; input?: string; label: string; message?: string };

/**
 * 对拍: makes an input from each seed, runs the reference and the program under test on it, and
 * stops at the first batch with an input they answer differently (the shortest one of it is
 * reported). Inputs that came before are not run again.
 */
export async function stressTest(o: {
  generator: Program;
  reference: Program;
  subject: Program;
  judgeLanguages: readonly string[];
  rules: OutputRules & { checker?: Checker };
  timeLimitMs: number;
  memoryLimitMb: number;
  from: number;
  rounds: number;
  signal: AbortSignal;
  onProgress?: (p: { done: number; loading: boolean }) => void;
}): Promise<StressEnd> {
  const { signal, rules } = o;
  const limits = { timeLimitMs: o.timeLimitMs, memoryLimitMb: o.memoryLimitMb };
  const run = (program: Program, stdins: string[], style: CodingStyle | undefined, extra: Partial<ProgramOptions> = {}) => {
    const runtime = runtimeFor(program.language, o.judgeLanguages);
    if (!runtime) throw new Error("判题服务不支持这种语言。");
    return runProgram(program, stdins, { runtime, style, sqlOrdered: rules.sqlOrdered, ...limits, signal, ...extra });
  };
  const seen = new Set<string>();
  let repeated = 0;
  for (let done = 0, batch = 0; done < o.rounds; batch++) {
    const seeds = seedsFrom(o.from + done, Math.min(BATCHES[Math.min(batch, BATCHES.length - 1)], o.rounds - done));
    const loading = (p: { loading: boolean }) => o.onProgress?.({ done, loading: p.loading });
    // A generator gets time enough whatever the question allows its answers.
    const made = await run(o.generator, seeds.map(seedStdin), "stdio", { timeLimitMs: 5000, onProgress: loading });
    const bad = made.findIndex((r) => !r.ok || !r.output.trim() || r.output.length > CODING_LIMITS.caseChars);
    if (bad >= 0) {
      const r = made[bad];
      const why = !r.ok ? { label: r.label, message: r.message } : r.output.trim() ? { label: "数据过长", message: `一组数据最多 ${CODING_LIMITS.caseChars} 字符` } : { label: "没有输出", message: "它需要把一组输入数据打印到标准输出" };
      return { kind: "broken", who: "generator", seed: seeds[bad], ...why };
    }
    const tests: { seed: number; input: string }[] = [];
    made.forEach((r, i) => (seen.has(r.output) ? repeated++ : (seen.add(r.output), tests.push({ seed: seeds[i], input: r.output }))));
    if (tests.length) {
      const stdins = tests.map((t) => t.input);
      // On the judge service the two run side by side; this browser runs one program at a time.
      const testing = () => run(o.subject, stdins, rules.style, { onProgress: loading });
      const together = [o.reference, o.subject].every((p) => runtimeFor(p.language, o.judgeLanguages) === "server");
      const [right, early] = await Promise.all([run(o.reference, stdins, rules.style, { onProgress: loading }), together ? testing() : null]);
      const wrong = right.findIndex((r) => !r.ok);
      if (wrong >= 0) return { kind: "broken", who: "reference", ...tests[wrong], label: right[wrong].label, message: right[wrong].message };
      if (printsNothing(right, rules.style)) return { kind: "broken", who: "reference", ...tests[0], ...NO_OUTPUT };
      const tested = early ?? (await testing());
      const judged = await compareRuns(tests.map((t, i) => ({ input: t.input, expected: right[i].output, run: tested[i] })), rules, signal);
      const failures = tests.map((t, i) => ({ ...t, i })).filter(({ i }) => !judged[i].same && !tested[i].skipped);
      if (failures.length) {
        const { i, seed, input } = failures.reduce((a, b) => (b.input.length < a.input.length ? b : a));
        const r = tested[i];
        return { kind: "found", compared: done + i, seed, input, expected: right[i].output, actual: r.output, label: r.ok ? VERDICT_LABEL.WA : r.label, message: r.ok ? judged[i].message : r.message };
      }
    }
    done += seeds.length;
    o.onProgress?.({ done, loading: false });
  }
  return { kind: "same", compared: seen.size, repeated };
}

/** Whether each run of the program under test is right, going by the reference's output (or the question's checker). */
async function compareRuns(list: { input: string; expected: string; run: ProgramRun }[], rules: OutputRules & { checker?: Checker }, signal: AbortSignal): Promise<{ same: boolean; message?: string }[]> {
  if (rules.comparison === "checker" && (rules.style ?? "stdio") === "stdio") {
    const { prepareChecker } = await import("@/components/code/browser-runner");
    const checker = await prepareChecker(rules.checker, signal);
    const out: { same: boolean; message?: string }[] = [];
    for (const t of list) {
      const v = t.run.ok ? await checker.check({ stdin: t.input, expected: t.expected }, t.run.output) : { accepted: false };
      out.push({ same: v.accepted, message: "message" in v ? v.message : undefined });
    }
    return out;
  }
  return list.map((t) => ({ same: t.run.ok && outputMatches(t.run.output, t.expected, rules) }));
}
