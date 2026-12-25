/**
 * 函数模式（核心代码模式）: the learner writes only the function(s). Each test case's input is a
 * call such as `twoSum([2, 7, 11, 15], 9)` (JavaScript / TypeScript: any expression or statements,
 * an async IIFE for timers and promises; Python: an expression, or statements that set `result`),
 * and its expected output is the returned value as JSON.
 *
 * The answer runs as an ordinary program — the learner's code followed by a small harness that
 * reads the call from standard input, evaluates it next to the learner's code, and prints the
 * value as canonical JSON after a marker — so the same task runs in the browser's workers and on
 * the judge service. What the code logs goes to standard error (shown as 控制台), never into the
 * result.
 *
 * A question may also state its types (coding-signature.ts); then Java, C++ and Go can be used too.
 */
import type { CodingLanguage } from "./question-types";
import { callInput, ownLines, TYPED_LANGUAGES, typedProgram, type Signature } from "./coding-signature";

export const FUNCTION_LANGUAGES: readonly CodingLanguage[] = ["javascript", "typescript", "python"];
/** Languages a function-style question can be answered in; with a signature, the typed ones as well. */
export const functionLanguages = (signature?: unknown): readonly CodingLanguage[] => (signature ? [...FUNCTION_LANGUAGES, ...TYPED_LANGUAGES] : FUNCTION_LANGUAGES);
export const supportsFunctionStyle = (language: string, signature?: unknown) => (functionLanguages(signature) as readonly string[]).includes(language);
/** Why a language cannot be used, in words. */
export const functionLanguagesNote = (signature?: unknown) => (signature ? "函数模式支持 JavaScript、TypeScript、Python、Java、C++ 和 Go。" : "函数模式只支持 JavaScript、TypeScript 和 Python；题目声明函数签名后还支持 Java、C++ 和 Go。");

/** Separates what the program logged from the value (ASCII record separators: never in real output). */
export const RESULT_MARK = "\u001eZL-RESULT\u001e";

/**
 * JavaScript harness (`ts`: with the type annotations tsc needs on the judge service). In the
 * browser the program body already runs inside an async function (so it awaits the call); on the
 * judge service it is a CommonJS script, so it starts the call and lets Node wait for it.
 */
function jsHarness(target: "browser" | "server", ts = false) {
  const any = ts ? ": any" : "";
  return `
;function __zlNorm(v${any})${any} {
  if (v === undefined || typeof v === "function" || typeof v === "symbol") return null;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number" && !Number.isFinite(v)) return String(v);
  if (v instanceof Map) return __zlNorm(Object.fromEntries(v));
  if (v instanceof Set) return Array.from(v).map(__zlNorm);
  if (Array.isArray(v)) return v.map(__zlNorm);
  if (v && typeof v === "object") {
    const o${any} = {};
    for (const k of Object.keys(v).sort()) o[k] = __zlNorm(v[k]);
    return o;
  }
  return v;
}
async function __zlMain() {
  const __zlCall = require("fs").readFileSync(0, "utf8");
  const __zlLog = console.log;
  console.log = console.info = console.debug = (...a${ts ? ": any[]" : ""}) => console.error(...a);
  let __zlValue${any};
  try {
    __zlValue = await eval(__zlCall);
  } finally {
    console.log = __zlLog;
  }
  // The call has returned: timers it left running (an interval never cleared) do not hold the case up.
  process.stdout.write("\\n" + ${JSON.stringify(RESULT_MARK)} + JSON.stringify(__zlNorm(__zlValue)) + "\\n", () => process.exit(0));
}
${target === "browser" ? "await __zlMain();" : `__zlMain().catch((e${any}) => { console.error(e && e.stack ? e.stack : String(e)); process.exit(1); });`}
`;
}

const PY_HARNESS = `

import sys as __zl_sys, json as __zl_json

def __zl_norm(v):
    if v is None or isinstance(v, (bool, str)):
        return v
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        if v != v or v in (float("inf"), float("-inf")):
            return "NaN" if v != v else "Infinity" if v > 0 else "-Infinity"
        return int(v) if v.is_integer() else v
    if isinstance(v, dict):
        return {str(k): __zl_norm(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [__zl_norm(x) for x in v]
    if isinstance(v, (set, frozenset)):
        return sorted((__zl_norm(x) for x in v), key=repr)
    return repr(v)

def __zl_main():
    src = __zl_sys.stdin.read()
    out = __zl_sys.stdout
    __zl_sys.stdout = __zl_sys.stderr
    try:
        try:
            value = eval(compile(src, "<case>", "eval"), globals())
        except SyntaxError:
            scope = dict(globals())
            exec(compile(src, "<case>", "exec"), scope)
            value = scope.get("result")
    finally:
        __zl_sys.stdout = out
    out.write("\\n" + ${JSON.stringify(RESULT_MARK)} + __zl_json.dumps(__zl_norm(value), ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\\n")

__zl_main()
`;

/**
 * The program that runs one case of a function-style answer. For the browser, JavaScript and
 * TypeScript arrive already compiled, so the plain JavaScript harness is appended.
 */
export function withFunctionHarness(language: string, code: string, target: "browser" | "server"): string {
  if (language === "python") return code + PY_HARNESS;
  if (target === "browser") return code + "\n" + jsHarness("browser");
  // `export function …`: the harness is a script that calls it by name, so the keyword is dropped (lines stay the same).
  const plain = code.replace(/^([ \t]*)export[ \t]+(?:default[ \t]+)?(?=(?:async[ \t]+)?(?:function|class|const|let|var|type|interface|enum|abstract)\b)/gm, "$1");
  return plain + "\n" + jsHarness("server", language === "typescript");
}

export type PreparedAnswer = {
  code: string;
  /** What the program reads for a case. Throws CallProblem when the case does not fit the signature. */
  input: (stdin: string) => string;
  /** A compiler's or program's message, with the learner's own line numbers. */
  message: (text: string) => string;
};

/**
 * The program that answers a question's cases with the learner's code: the code itself, or in
 * function style with what calls it. Every place that runs an answer goes through here.
 */
export function prepareAnswer(language: string, code: string, rules: { style?: string; signature?: Signature }, target: "browser" | "server"): PreparedAnswer {
  const same = (text: string) => text;
  if (rules.style !== "function") return { code, input: same, message: same };
  const { signature } = rules;
  if (!signature) return { code: withFunctionHarness(language, code, target), input: same, message: same };
  const typed = typedProgram(language, signature, code, target);
  return {
    code: supportsFunctionStyle(language) ? withFunctionHarness(language, typed.code, target) : typed.code,
    input: (stdin) => callInput(language, signature, stdin),
    message: (text) => ownLines(language, text),
  };
}

/** The returned value (JSON) and what was logged before it. Without the marker the call never returned. */
export function splitFunctionOutput(stdout: string): { value: string | null; logs: string } {
  const at = stdout.lastIndexOf(RESULT_MARK);
  if (at < 0) return { value: null, logs: stdout };
  return { value: stdout.slice(at + RESULT_MARK.length).trim(), logs: stdout.slice(0, at).replace(/\n$/, "") };
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
  return v;
}

/** JSON written by an author, in the form the harness prints (keys sorted, no spaces); null when it is not JSON. */
export function canonicalJson(text: string): string | null {
  try {
    return JSON.stringify(sortKeys(JSON.parse(text)));
  } catch {
    return null;
  }
}

/** Whole numbers must be the same number (an answer off by one is wrong however large it is); others may differ by rounding. */
function sameNumber(a: number, b: number): boolean {
  return a === b || (!(Number.isInteger(a) && Number.isInteger(b)) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
}

/** Whole numbers too long for JavaScript, kept digit by digit. */
class Big {
  constructor(readonly digits: string) {}
}
/** JSON.parse that does not round long whole numbers. */
function parseExact(text: string): unknown {
  JSON.parse(text);
  // Outside strings only: a string is matched as a whole and left alone.
  const marked = text.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (m) => (/^-?\d{16,}$/.test(m) ? `{"\\u0000big":"${m}"}` : m));
  return JSON.parse(marked, (_, v: unknown) => (v && typeof v === "object" && "\u0000big" in v ? new Big(String((v as Record<string, unknown>)["\u0000big"])) : v));
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a instanceof Big && b instanceof Big) return a.digits === b.digits;
  if (a instanceof Big && typeof b === "number") return Number(a.digits) === b;
  if (b instanceof Big && typeof a === "number") return Number(b.digits) === a;
  if (typeof a === "number" && typeof b === "number") return sameNumber(a, b);
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
}

/** Whether a returned value (JSON) equals the expected one: the same JSON value; whole numbers exactly, others within 1e-9. */
export function sameValue(actual: string, expected: string): boolean {
  try {
    return deepEqual(parseExact(actual), parseExact(expected));
  } catch {
    return actual.trim() === expected.trim();
  }
}

/** Starting point for a function-style answer when the question has no starter code. */
export const FUNCTION_TEMPLATE: Partial<Record<CodingLanguage, string>> = {
  javascript: "/**\n * 按题目要求实现函数（不需要读取输入或打印结果）\n */\nfunction solution() {\n\n}\n",
  typescript: "/**\n * 按题目要求实现函数（不需要读取输入或打印结果）\n */\nfunction solution(): unknown {\n\n}\n",
  python: "# 按题目要求实现函数（不需要读取输入或打印结果）\ndef solution():\n    pass\n",
};
