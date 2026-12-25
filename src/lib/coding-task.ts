import { z } from "zod";
import { sameValue, splitFunctionOutput } from "./coding-function";
import { signatureSchema, type Signature } from "./coding-signature";

/** Test data limits: per case (characters), per question (cases, and bytes of the serialised list). */
export const CODING_LIMITS = { caseChars: 65536, cases: 1000, totalBytes: 4_000_000 } as const;

export const codingCaseSchema = z.object({ stdin: z.string().max(CODING_LIMITS.caseChars), expected: z.string().max(CODING_LIMITS.caseChars) }).strict();
export const codingCasesSchema = z.array(codingCaseSchema).max(CODING_LIMITS.cases);

/** Inputs per request when running code on the judge service: at most so many, and so many bytes (at least one). */
export const EXECUTE_LIMITS = { cases: 200, bytes: 600_000 } as const;
/** How many of the next inputs go into one request. */
export function nextInputs(stdins: string[], from = 0): string[] {
  let to = from, bytes = 0;
  while (to < stdins.length && to - from < EXECUTE_LIMITS.cases) {
    bytes += new TextEncoder().encode(JSON.stringify(stdins[to])).length;
    if (to > from && bytes > EXECUTE_LIMITS.bytes) break;
    to++;
  }
  return stdins.slice(from, to);
}

/** Runs that hit the time limit may take this long together; the cases after that are not run. */
export const TIMEOUT_BUDGET_MS = 120_000;
export const TIMEOUTS_USED_UP = `超时的用例已累计运行 ${TIMEOUT_BUDGET_MS / 60_000} 分钟，没有再运行这个用例`;
/** After how many timeouts a run ends, when each takes `limitMs` (at least the three that end it at the start). */
export const maxTimeouts = (limitMs: number) => Math.max(3, Math.ceil(TIMEOUT_BUDGET_MS / limitMs));

/** How many test cases AI can draft in one request. */
export const AI_CASE_COUNTS = [5, 10, 25, 50] as const;
/** Size of test data as it is stored and sent to the judge. */
export const casesBytes = (cases: CodingCase[]) => new TextEncoder().encode(JSON.stringify(cases)).length;
/** How many of the first `incoming` cases fit next to the existing ones, by number and size. */
export function casesThatFit(existing: CodingCase[], incoming: CodingCase[]): number {
  let bytes = casesBytes(existing), n = 0;
  while (n < incoming.length && existing.length + n < CODING_LIMITS.cases) {
    bytes += casesBytes([incoming[n]]);
    if (bytes > CODING_LIMITS.totalBytes) break;
    n++;
  }
  return n;
}
export type CodingCase = z.infer<typeof codingCaseSchema>;
export const COMPARISONS = ["exact", "trim-end", "tokens", "checker"] as const;
export type Comparison = (typeof COMPARISONS)[number];
/** Languages a custom checker (special judge) can be written in: both run in the browser and on the judge service. */
export const CHECKER_LANGUAGES = ["javascript", "python"] as const;
export type CheckerLanguage = (typeof CHECKER_LANGUAGES)[number];
export const checkerSchema = z.object({ language: z.enum(CHECKER_LANGUAGES), code: z.string().max(20000) }).strict();
export type Checker = z.infer<typeof checkerSchema>;
/** A checker gets these limits per case, whatever the question's limits are. */
export const CHECKER_LIMITS = { timeLimitMs: 5000, memoryLimitMb: 256 } as const;

/**
 * How an answer is called:
 *   stdio     reads standard input and prints the answer (ACM style)
 *   function  only writes the function(s); each case's input is a call (`twoSum([2, 7], 9)`),
 *             its expected output the returned value as JSON (core-code / LeetCode style)
 *   sql       a query run against a fresh database built by the case's input (CREATE TABLE … /
 *             INSERT …); its rows are the output.
 */
export const CODING_STYLES = ["stdio", "function", "sql"] as const;
export type CodingStyle = (typeof CODING_STYLES)[number];

/**
 * The database a SQL question is written for. SQLite and PostgreSQL run in the learner's browser,
 * compiled to WebAssembly; MySQL runs on the judge service, in its sandbox.
 */
export const SQL_DIALECTS = ["sqlite", "postgres", "mysql"] as const;
export type SqlDialect = (typeof SQL_DIALECTS)[number];
export const DIALECT_LABEL: Record<SqlDialect, string> = { sqlite: "SQLite", postgres: "PostgreSQL", mysql: "MySQL" };

/** What decides how an answer is run and in which languages. */
export type CallRules = { style?: CodingStyle; signature?: Signature; sqlDialect?: SqlDialect };

export const codingSettings = {
  style: z.enum(CODING_STYLES).optional(),
  /** SQL: rows must come in the expected order (otherwise any order is accepted). */
  sqlOrdered: z.boolean().optional(),
  /** SQL: the database (SQLite without one). */
  sqlDialect: z.enum(SQL_DIALECTS).optional(),
  /** Function style: names and types, which Java, C++ and Go need. */
  signature: signatureSchema.optional(),
  mode: z.enum(["acm", "oi"]).optional(),
  timeLimitMs: z.number().int().min(100).max(10000).optional(),
  memoryLimitMb: z.number().int().min(16).max(500).optional(),
  /** "checker": a program decides whether each output is acceptable (answers with several correct outputs). */
  comparison: z.enum(COMPARISONS).optional(),
  checker: checkerSchema.optional(),
  samples: codingCasesSchema.optional(),
  starterMd: z.string().max(20000).optional(),
};

/** Markdown is an authoring format; the executable starter contains only source code. */
export function starterSource(markdown: string): string {
  return markdown.match(/^\s*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n\1\s*$/)?.[2] ?? markdown;
}

/**
 * Custom checker protocol: the checker reads one line of JSON {"input", "output", "expected"} on
 * standard input and prints AC (or OK / YES / true / 1) on its first line to accept the output;
 * anything else rejects it. Further lines are a message shown with the verdict.
 */
export const checkerStdin = (c: CodingCase, output: string) => `${JSON.stringify({ input: c.stdin, output, expected: c.expected })}\n`;

export function checkerVerdict(stdout: string): { accepted: boolean; message?: string } {
  const [first = "", ...rest] = stdout.replace(/\r\n/g, "\n").trim().split("\n");
  const accepted = /^(ac|ok|yes|true|1|accepted)$/i.test(first.trim());
  const message = rest.join("\n").trim() || (accepted ? "" : first.trim());
  return { accepted, ...(message ? { message: message.slice(0, 300) } : {}) };
}

export const CHECKER_TEMPLATES: Record<CheckerLanguage, string> = {
  python: `import json, sys

data = json.loads(sys.stdin.read())
inp, out, exp = data["input"], data["output"], data["expected"]

# 示例：输出任意一个正确答案即可——这里检查输出的两个数之和等于输入的目标值
target = int(inp.split()[0])
try:
    a, b = map(int, out.split()[:2])
except ValueError:
    print("WA")
    print("输出格式不正确")
    sys.exit()
print("AC" if a + b == target else "WA")
`,
  javascript: `const { input, output, expected } = JSON.parse(require("fs").readFileSync(0, "utf8"));

// 示例：允许 1e-6 以内的浮点误差
const a = output.trim().split(/\\s+/).map(Number);
const b = expected.trim().split(/\\s+/).map(Number);
const ok = a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 1e-6);
console.log(ok ? "AC" : "WA");
if (!ok) console.log(\`期望 \${expected.trim()}，实际 \${output.trim()}\`);
`,
};

/** Output comparison, the same rules as the judge service (services/judge/contracts.ts). A checker is run separately. */
export function compareOutput(actual: string, expected: string, mode: Exclude<Comparison, "checker"> = "tokens"): boolean {
  const a = actual.replace(/\r\n/g, "\n"), b = expected.replace(/\r\n/g, "\n");
  if (mode === "exact") return a === b;
  if (mode === "trim-end") return a.trimEnd() === b.trimEnd();
  const tokens = (s: string) => (s.trim() ? s.trim().split(/\s+/) : []);
  return JSON.stringify(tokens(a)) === JSON.stringify(tokens(b));
}

/** Labels for a case's parts in each style of question. */
export const CASE_LABELS: Record<CodingStyle, { input: string; expected: string; actual: string }> = {
  stdio: { input: "输入", expected: "期望输出", actual: "实际输出" },
  function: { input: "调用", expected: "期望返回值", actual: "实际返回值" },
  sql: { input: "建表与数据", expected: "期望结果", actual: "查询结果" },
};

export type OutputRules = CallRules & { comparison?: Comparison; sqlOrdered?: boolean };

/** The settings of a question that running and comparing an answer takes. */
export const runRules = (q: OutputRules & { checker?: Checker }) => ({ style: q.style, signature: q.signature, sqlDialect: q.sqlDialect, sqlOrdered: q.sqlOrdered, comparison: q.comparison, checker: q.checker });

/** Rows of a SQL result, sorted (a query without ORDER BY may return them in any order). */
const sortedRows = (s: string) => s.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim().split(/\s+/).join(" ")).filter(Boolean).sort().join("\n");

/**
 * Whether what a program printed answers a case (a checker is run separately): a function's
 * returned value is compared as JSON, SQL rows in any order unless the question asks for its
 * order, anything else by the question's comparison.
 */
export function outputMatches(actual: string, expected: string, rules: OutputRules): boolean {
  if (rules.style === "function") return sameValue(actual, expected);
  if (rules.style === "sql" && !rules.sqlOrdered) return sortedRows(actual) === sortedRows(expected);
  return compareOutput(actual, expected, rules.comparison === "checker" ? undefined : rules.comparison);
}

/** What a run printed as shown and compared: a function's returned value, apart from what it logged. */
export function programOutput(stdout: string, style?: CodingStyle): { output: string; logs: string; returned: boolean } {
  if (style !== "function") return { output: stdout, logs: "", returned: true };
  const { value, logs } = splitFunctionOutput(stdout);
  return { output: value ?? "", logs, returned: value !== null };
}

export const VERDICTS = ["AC", "WA", "CE", "RE", "TLE", "OLE"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const VERDICT_LABEL: Record<Verdict, string> = {
  AC: "通过",
  WA: "答案错误",
  CE: "编译错误",
  RE: "运行错误",
  TLE: "超出时间限制",
  OLE: "输出超限",
};

/**
 * Practice judges the first 60 % of a question's test cases (public samples first, rounded down,
 * at least one); an exam judges all of them.
 */
export const PRACTICE_SHARE = 0.6;
export const practiceCaseCount = (total: number) => (total > 0 ? Math.max(1, Math.floor(total * PRACTICE_SHARE)) : 0);
export const practiceCases = (all: CodingCase[]) => all.slice(0, practiceCaseCount(all.length));

export function codingScore(passed: number, total: number, mode: "acm" | "oi" = "oi") {
  const correct = passed === total;
  return { correct, score: mode === "acm" ? (correct ? 1 : 0) : passed / total };
}
