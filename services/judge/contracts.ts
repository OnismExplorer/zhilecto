import { z } from "zod";

// This file lives ONLY on the judge host. Never place it under public/ or return it to clients.
export const problemSchema = z.object({
  languages: z.record(z.string().min(1).max(20), z.number().int().positive()).refine((v) => Object.keys(v).length > 0),
  comparison: z.enum(["exact", "trim-end", "tokens"]).default("trim-end"),
  cpuSeconds: z.number().positive().max(10).default(2),
  wallSeconds: z.number().positive().max(20).default(5),
  memoryKb: z.number().int().min(16000).max(512000).default(256000),
  cases: z.array(z.object({ stdin: z.string().max(65536), expected: z.string().max(65536) }).strict()).min(1).max(50),
}).strict();
export const catalogSchema = z.record(z.string().min(1).max(100), problemSchema);

export const requestSchema = z.object({
  questionId: z.string().min(1).max(100),
  language: z.string().min(1).max(20),
  code: z.string().min(1).max(100000).refine((s) => !!s.trim()),
  taskHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  // Only a trusted, authenticated app server may supply a DB-authored task.
  task: problemSchema.optional(),
}).strict();

export type Catalog = z.output<typeof catalogSchema>;
export type Submission = z.output<typeof requestSchema>;
export type Verdict = "AC" | "WA" | "TLE" | "CE" | "RE" | "OLE";
export type RunResult = { passed: number; total: number; verdict: Verdict; message: string };
/** What one run printed, before any comparison. NOT_UTF8: the output is not valid UTF-8 text. */
export type ExecVerdict = "OK" | "CE" | "RE" | "TLE" | "OLE" | "NOT_UTF8";
export type ExecOutcome = { verdict: ExecVerdict; stdout?: string };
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

/** Decodes base64 program output: OLE beyond the case size limit, NOT_UTF8 for binary output. */
export function decodeOutput(encoded: string): ExecOutcome {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error("Invalid base64");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > 65536) return { verdict: "OLE" };
  // Invalid UTF-8 is never silently replaced and accepted as valid output.
  try { return { verdict: "OK", stdout: new TextDecoder("utf-8", { fatal: true }).decode(bytes) }; } catch { return { verdict: "NOT_UTF8" }; }
}
