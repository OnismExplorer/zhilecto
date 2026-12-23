import { z } from "zod";

// This file lives ONLY on the judge host. Never place it under public/ or return it to clients.
export const problemSchema = z.object({
  languages: z.record(z.string().min(1).max(20), z.number().int().positive()).refine((v) => Object.keys(v).length > 0),
  comparison: z.enum(["exact", "trim-end", "tokens"]).default("trim-end"),
  cpuSeconds: z.number().positive().max(10).default(2),
  wallSeconds: z.number().positive().max(20).default(5),
  memoryKb: z.number().int().min(16000).max(512000).default(256000),
  // An input can be longer than a question's own (65536 characters): a custom checker's holds a case's input, output and answer.
  cases: z.array(z.object({ stdin: z.string().max(400_000), expected: z.string().max(65536) }).strict()).min(1).max(1000),
}).strict();
export const catalogSchema = z.record(z.string().min(1).max(100), problemSchema);

export const requestSchema = z.object({
  questionId: z.string().min(1).max(100),
  language: z.string().min(1).max(20),
  code: z.string().min(1).max(100000).refine((s) => !!s.trim()),
  taskHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  // Only a trusted, authenticated app server may supply a DB-authored task.
  task: problemSchema.optional(),
  /**
   * /execute only: how long to go on starting cases. The answer then holds the outcomes of the
   * first cases (at least one), and the caller asks again for the rest. It also ends early where the
   * rest cannot differ (see restOfCases). Without it every case gets an outcome.
   */
  budgetMs: z.number().int().min(100).max(60_000).optional(),
}).strict();

export type Catalog = z.output<typeof catalogSchema>;
export type Submission = z.output<typeof requestSchema>;
export type Verdict = "AC" | "WA" | "TLE" | "CE" | "RE" | "OLE";
export type RunResult = { passed: number; total: number; verdict: Verdict; message: string };
/** What one run printed, before any comparison. NOT_UTF8: the output is not valid UTF-8 text. */
export type ExecVerdict = "OK" | "CE" | "RE" | "TLE" | "OLE" | "NOT_UTF8";
/**
 * `message`: what the compiler, or the program on standard error, said (its last part); shown to the
 * learner, never compared. `timeMs`: how long it ran, when the executor says.
 */
export type ExecOutcome = { verdict: ExecVerdict; stdout?: string; message?: string; timeMs?: number };
/** The outcome of each case, in order; only of the first ones when the request has a `budgetMs`. */
export type Execute = (request: Submission, problem: Catalog[string], signal?: AbortSignal) => Promise<ExecOutcome[]>;

export class JudgeFailure extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function compareOutput(actual: string, expected: string, mode: Catalog[string]["comparison"]): boolean {
  const normalize = (s: string) => s.replace(/\r\n/g, "\n");
  const a = normalize(actual), b = normalize(expected);
  if (mode === "exact") return a === b;
  if (mode === "trim-end") return a.trimEnd() === b.trimEnd();
  const tokens = (s: string) => s.trim() ? s.trim().split(/\s+/) : [];
  return JSON.stringify(tokens(a)) === JSON.stringify(tokens(b));
}

/** Grades executed cases against the expected answers (first failure gives the verdict). */
export function judgeOutcomes(outcomes: ExecOutcome[], problem: Catalog[string], label = ""): RunResult {
  const verdicts: Verdict[] = outcomes.map((o, i) => o.verdict === "OK" ? (compareOutput(o.stdout ?? "", problem.cases[i].expected, problem.comparison) ? "AC" : "WA") : o.verdict === "NOT_UTF8" ? "WA" : o.verdict);
  const passed = verdicts.filter((v) => v === "AC").length;
  const verdict = verdicts.find((v) => v !== "AC") ?? "AC";
  return { passed, total: verdicts.length, verdict, message: `${label}${verdict} · 通过 ${passed}/${verdicts.length}` };
}

/** The parts of an outcome an executor may leave out. When long, a compiler's first errors matter most, and a program's last words. */
export function said(message?: string | null, timeMs?: number, keep: "start" | "end" = "end"): Pick<ExecOutcome, "message" | "timeMs"> {
  const text = message?.trim() ?? "";
  const shown = text.length <= 4200 ? text : keep === "start" ? `${text.slice(0, 4000)}…` : `…${text.slice(-4000)}`;
  return { ...(shown ? { message: shown } : {}), ...(timeMs === undefined ? {} : { timeMs }) };
}

/** Once the first cases all run out of time the answer is not going to finish: the rest are not run. */
export const TIMEOUTS_TO_STOP = 3;
export const NOT_RUN = `前 ${TIMEOUTS_TO_STOP} 个用例都超时，没有再运行这个用例`;

/**
 * Executors that run cases one after another stop early when the rest cannot differ: the code does
 * not compile, or the first cases all timed out. Null: go on; otherwise the outcome of the rest.
 */
export function restOfCases(done: ExecOutcome[]): ExecOutcome | null {
  if (done[0]?.verdict === "CE") return done[0];
  const first = done.slice(0, TIMEOUTS_TO_STOP);
  return first.length === TIMEOUTS_TO_STOP && first.every((o) => o.verdict === "TLE") ? { verdict: "TLE", message: NOT_RUN } : null;
}

/** Outcomes for every case: those that ran, then the same one for the rest when they cannot differ. */
export function withRest(ran: ExecOutcome[], total: number): ExecOutcome[] {
  const rest = ran.length < total ? restOfCases(ran) : null;
  return rest ? [...ran, ...Array.from({ length: total - ran.length }, () => ({ ...rest }))] : ran;
}

/** Decodes base64 program output: OLE beyond the case size limit, NOT_UTF8 for binary output. */
export function decodeOutput(encoded: string): ExecOutcome {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error("Invalid base64");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > 65536) return { verdict: "OLE" };
  // Invalid UTF-8 is never silently replaced and accepted as valid output.
  try { return { verdict: "OK", stdout: new TextDecoder("utf-8", { fatal: true }).decode(bytes) }; } catch { return { verdict: "NOT_UTF8" }; }
}
