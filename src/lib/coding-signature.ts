/**
 * 函数签名: the types of a function-style question. JavaScript, TypeScript and Python run a call
 * as it is written; Java, C++ and Go need types, so a question that states them can be answered in
 * those languages too. From the signature come the starter code of every language, the check that
 * each case fits, and the program around the answer (in Java and C++ a method of `class Solution`,
 * in Go a function, as on LeetCode).
 *
 * A case stays what the author wrote — `twoSum([2, 7, 11, 15], 9)` — and is translated just
 * before it runs: into a call for JavaScript and Python, and into plain tokens for the others,
 * so their programs need no parser (lengths before elements, text as hexadecimal UTF-8).
 */
import { z } from "zod";
import type { CodingLanguage } from "./question-types";

const SCALARS = ["int", "long", "double", "bool", "char", "string"] as const;
const NODES = ["ListNode", "TreeNode"] as const;
export const VALUE_TYPES = [...SCALARS, ...SCALARS.map((t) => `${t}[]` as const), ...SCALARS.map((t) => `${t}[][]` as const), ...NODES, "ListNode[]"] as const;
export type ValueType = (typeof VALUE_TYPES)[number];
/** What a function without a result is judged by: its first argument, as the call left it. */
export const RETURN_TYPES = [...VALUE_TYPES, "void"] as const;
export type ReturnType = (typeof RETURN_TYPES)[number];

export const TYPE_NOTE: Partial<Record<ReturnType, string>> = {
  ListNode: "链表",
  "ListNode[]": "链表数组",
  TreeNode: "二叉树",
  void: "没有返回值，看第一个参数",
};

/** Languages whose function-style answers need the question's signature. */
export const TYPED_LANGUAGES: readonly CodingLanguage[] = ["java", "cpp", "go"];
export const MAX_PARAMS = 8;

// Names that are a keyword (or, for the generated programs, taken) in one of the languages.
const RESERVED = new Set(
  (
    "abstract and as assert async auto await bool boolean break byte case catch chan char class const constexpr continue debugger def default defer del delete do double elif else enum eval except " +
    "explicit export extends extern false final finally float for friend from func function global go goto if implements import in inline instanceof int interface is lambda let long map mutable " +
    "namespace native new nil nonlocal noexcept None not null operator or package pass private protected public raise range register return select self short signed sizeof static string struct super switch " +
    "synchronized template this throw throws transient true True False try type typedef typeid typename typeof union unsigned using var virtual void volatile while with yield main Main Solution ListNode TreeNode"
  ).split(" "),
);
const nameSchema = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `请填写${what}`)
    .max(60, `${what}最多 60 字符`)
    .regex(/^[A-Za-z][A-Za-z0-9_]*$/, `${what}只能用字母、数字和下划线，并以字母开头`)
    .refine((s) => !RESERVED.has(s) && !s.startsWith("__"), { error: (i) => `“${i.input}”是某种语言的关键字或保留名，请换一个${what}` });

export const signatureSchema = z
  .object({
    name: nameSchema("函数名"),
    params: z.array(z.object({ name: nameSchema("参数名"), type: z.enum(VALUE_TYPES) }).strict()).max(MAX_PARAMS, `最多 ${MAX_PARAMS} 个参数`),
    returns: z.enum(RETURN_TYPES),
  })
  .strict()
  .refine((s) => new Set(s.params.map((p) => p.name)).size === s.params.length, "参数名不能重复")
  .refine((s) => !s.params.some((p) => p.name === s.name), "参数名不能和函数名相同")
  .refine((s) => s.returns !== "void" || s.params.length > 0, "没有返回值的函数至少要有一个参数（判断它被改成了什么）");
export type Signature = z.output<typeof signatureSchema>;

export const EMPTY_SIGNATURE: Signature = { name: "", params: [{ name: "nums", type: "int[]" }], returns: "int" };

/** `twoSum(nums: int[], target: int) → int[]` */
export const signatureText = (s: Signature) => `${s.name || "函数名"}(${s.params.map((p) => `${p.name}: ${p.type}`).join(", ")}) → ${s.returns}`;

// ---------------------------------------------------------------------------
// Reading a case: one call with literal arguments
// ---------------------------------------------------------------------------

type Literal = { t: "num"; raw: string } | { t: "str"; v: string } | { t: "bool"; v: boolean } | { t: "null" } | { t: "arr"; items: Literal[] };

/** Why a case cannot run, in words for its author. */
export class CallProblem extends Error {}

const NUMBER = /-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", "0": "\0" };

class Reader {
  at = 0;
  constructor(private readonly text: string) {}

  private match(re: RegExp): string | null {
    re.lastIndex = this.at;
    const m = re.exec(this.text);
    if (!m) return null;
    this.at += m[0].length;
    return m[0];
  }
  private space() {
    this.match(/\s*/y);
  }
  private take(c: string): boolean {
    this.space();
    if (this.text[this.at] !== c) return false;
    this.at++;
    return true;
  }
  private bad(): never {
    const rest = this.text.slice(this.at, this.at + 12).split("\n")[0];
    throw new CallProblem(rest ? `“${rest}”这里写得不对：参数只能是数字、字符串、true / false、null 和数组` : "没有写完");
  }

  private list(close: string): Literal[] {
    const items: Literal[] = [];
    if (this.take(close)) return items;
    for (;;) {
      items.push(this.value());
      if (this.take(close)) return items;
      if (!this.take(",")) this.bad();
      if (this.take(close)) return items;
    }
  }

  value(): Literal {
    this.space();
    const c = this.text[this.at];
    if (c === "[") {
      this.at++;
      return { t: "arr", items: this.list("]") };
    }
    if (c === '"' || c === "'") return { t: "str", v: this.string(c) };
    const raw = this.match(NUMBER);
    if (raw) return { t: "num", raw: raw.startsWith(".") || raw.startsWith("-.") ? raw.replace(".", "0.") : raw };
    const from = this.at;
    const word = this.match(WORD);
    if (word === "true" || word === "True") return { t: "bool", v: true };
    if (word === "false" || word === "False") return { t: "bool", v: false };
    if (word === "null" || word === "None" || word === "undefined") return { t: "null" };
    this.at = from;
    return this.bad();
  }

  private string(quote: string): string {
    let out = "";
    for (this.at++; this.at < this.text.length; this.at++) {
      const c = this.text[this.at];
      if (c === quote) return this.at++, out;
      if (c === "\n") break;
      if (c !== "\\") {
        out += c;
        continue;
      }
      const e = this.text[++this.at];
      const hex = e === "u" ? /^[0-9a-fA-F]{4}/.exec(this.text.slice(this.at + 1))?.[0] : e === "x" ? /^[0-9a-fA-F]{2}/.exec(this.text.slice(this.at + 1))?.[0] : undefined;
      if (hex) this.at += hex.length;
      out += hex ? String.fromCharCode(parseInt(hex, 16)) : (ESCAPES[e] ?? e ?? "");
    }
    throw new CallProblem("字符串没有写完（缺少引号）");
  }

  call(name: string): Literal[] {
    this.space();
    const called = this.match(WORD);
    if (called !== name || !this.take("(")) throw new CallProblem(`应该是一次 ${name}(…) 调用`);
    const args = this.list(")");
    this.take(";");
    this.end("调用后面还有别的内容");
    return args;
  }

  end(message: string) {
    this.space();
    if (this.at < this.text.length) throw new CallProblem(message);
  }
}

const EXAMPLE: Record<ValueType, string> = Object.fromEntries(
  VALUE_TYPES.map((t) => {
    const one: Record<string, string> = { int: "1", long: "10000000000", double: "1.5", bool: "true", char: '"a"', string: '"abc"', ListNode: "[1, 2, 3]", TreeNode: "[1, null, 2]" };
    const base = t.replace(/\[\]/g, "");
    const depth = (t.length - base.length) / 2;
    return [t, Array.from({ length: depth }).reduce<string>((s) => `[${s}]`, one[base])];
  }),
) as Record<ValueType, string>;

/** `twoSum([1], 1)`: a call of the right form, for hints and generators. */
export const exampleCall = (s: Signature) => `${s.name}(${s.params.map((p) => EXAMPLE[p.type]).join(", ")})`;

const RANGE = { int: [BigInt("-2147483648"), BigInt("2147483647")], long: [BigInt("-9223372036854775808"), BigInt("9223372036854775807")] } as const;

const hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

/** A value as the tokens the Java, C++ and Go programs read; throws when it is not of the type. */
function tokens(type: string, v: Literal, out: string[]): void {
  const wrong = () => new CallProblem(`应该是 ${type}，例如 ${EXAMPLE[type as ValueType]}`);
  if (type.endsWith("[]") || type === "ListNode" || type === "TreeNode") {
    // An empty list or tree can be written as null.
    const items = v.t === "arr" ? v.items : v.t === "null" && !type.endsWith("[]") ? [] : null;
    if (!items) throw wrong();
    out.push(String(items.length));
    items.forEach((x, i) => {
      if (type.endsWith("[]")) return tokens(type.slice(0, -2), x, out);
      if (type === "TreeNode" && x.t === "null") {
        if (i === 0) throw new CallProblem("二叉树的根节点不能是 null，空树写成 []");
        return out.push("n");
      }
      if (x.t !== "num") throw wrong();
      return tokens("int", x, out);
    });
    return;
  }
  if (type === "int" || type === "long") {
    if (v.t !== "num" || !/^-?\d+$/.test(v.raw)) throw wrong();
    const n = BigInt(v.raw);
    if (n < RANGE[type][0] || n > RANGE[type][1]) throw new CallProblem(`${v.raw} 超出了 ${type} 的范围${type === "int" ? "，可以改用 long" : ""}`);
    out.push(String(n));
  } else if (type === "double") {
    if (v.t !== "num") throw wrong();
    out.push(v.raw);
  } else if (type === "bool") {
    if (v.t !== "bool") throw wrong();
    out.push(v.v ? "1" : "0");
  } else {
    if (v.t !== "str") throw wrong();
    if (type === "char") {
      if (v.v.length !== 1 || v.v.charCodeAt(0) > 126) throw new CallProblem(`char 是一个英文字符，例如 "a"${v.v.length > 1 ? "；更长的文字用 string" : ""}`);
      out.push(String(v.v.charCodeAt(0)));
    } else out.push(`x${hex(v.v)}`);
  }
}

function readCall(s: Signature, text: string): { args: Literal[]; tokens: string[] } {
  const args = new Reader(text).call(s.name);
  if (args.length !== s.params.length) throw new CallProblem(`${s.name} 有 ${s.params.length} 个参数，这里写了 ${args.length} 个`);
  const out: string[] = [];
  args.forEach((a, i) => {
    try {
      tokens(s.params[i].type, a, out);
    } catch (e) {
      throw e instanceof CallProblem ? new CallProblem(`参数 ${s.params[i].name}：${e.message}`) : e;
    }
  });
  return { args, tokens: out };
}

/** Why a case does not fit the signature, or null. An empty expected value is one still to be filled in. */
export function caseProblem(s: Signature, c: { stdin: string; expected: string }): string | null {
  try {
    readCall(s, c.stdin);
  } catch (e) {
    if (e instanceof CallProblem) return `调用无效：${e.message}`;
    throw e;
  }
  if (!c.expected.trim()) return null;
  try {
    const r = new Reader(c.expected);
    const v = r.value();
    r.end("后面还有别的内容");
    // Numbers that are not finite are printed as text.
    if (s.returns.startsWith("double") && v.t === "str") return null;
    tokens(s.returns === "void" ? s.params[0].type : s.returns, v, []);
    return null;
  } catch (e) {
    if (e instanceof CallProblem) return `期望返回值${s.returns === "void" ? `（${s.params[0].name} 被改成的样子）` : ""}：${e.message}`;
    throw e;
  }
}

const js = (v: Literal): string => (v.t === "num" ? v.raw : v.t === "str" ? JSON.stringify(v.v) : v.t === "bool" ? String(v.v) : v.t === "null" ? "null" : `[${v.items.map(js).join(",")}]`);
const py = (v: Literal): string => (v.t === "num" ? v.raw : v.t === "str" ? JSON.stringify(v.v) : v.t === "bool" ? (v.v ? "True" : "False") : v.t === "null" ? "None" : `[${v.items.map(py).join(",")}]`);

/** What the program of `language` reads for a case (throws CallProblem when the case does not fit). */
export function callInput(language: string, s: Signature, text: string): string {
  const call = readCall(s, text);
  if (language === "python") return `__zl_typed([${call.args.map(py).join(",")}])`;
  if (language === "javascript" || language === "typescript") return `__zlTyped(${s.name}, [${call.args.map(js).join(",")}])`;
  return `${call.tokens.join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// Names of the types in each language, and the starter code
// ---------------------------------------------------------------------------

const NAMES: Record<string, Record<string, string>> = {
  javascript: { int: "number", long: "number", double: "number", bool: "boolean", char: "character", string: "string", ListNode: "ListNode", TreeNode: "TreeNode", void: "void" },
  typescript: { int: "number", long: "number", double: "number", bool: "boolean", char: "string", string: "string", ListNode: "ListNode | null", TreeNode: "TreeNode | null", void: "void" },
  python: { int: "int", long: "int", double: "float", bool: "bool", char: "str", string: "str", ListNode: "Optional[ListNode]", TreeNode: "Optional[TreeNode]", void: "None" },
  java: { int: "int", long: "long", double: "double", bool: "boolean", char: "char", string: "String", ListNode: "ListNode", TreeNode: "TreeNode", void: "void" },
  cpp: { int: "int", long: "long long", double: "double", bool: "bool", char: "char", string: "string", ListNode: "ListNode*", TreeNode: "TreeNode*", void: "void" },
  go: { int: "int", long: "int64", double: "float64", bool: "bool", char: "byte", string: "string", ListNode: "*ListNode", TreeNode: "*TreeNode", void: "" },
};

/** `int[][]` in a language: `vector<vector<int>>`, `[][]int`, … */
function typeName(language: string, type: ReturnType): string {
  const base = type.replace(/\[\]/g, "");
  const depth = (type.length - base.length) / 2;
  const name = NAMES[language][base];
  const wrap = (s: string) => (language === "cpp" ? `vector<${s}>` : language === "go" ? `[]${s}` : language === "python" ? `List[${s}]` : s.includes("|") ? `(${s})[]` : `${s}[]`);
  return Array.from({ length: depth }).reduce<string>(wrap, name);
}

const uses = (s: Signature, node: string) => [s.returns, ...s.params.map((p) => p.type)].some((t) => t.startsWith(node));

/** The node types, as the learner's code sees them. Java's are package-private so the starter may repeat them in its comment. */
const NODE_CODE: Record<string, Record<(typeof NODES)[number], string>> = {
  javascript: {
    ListNode: "class ListNode {\n  constructor(val, next) {\n    this.val = val === undefined ? 0 : val;\n    this.next = next === undefined ? null : next;\n  }\n}",
    TreeNode: "class TreeNode {\n  constructor(val, left, right) {\n    this.val = val === undefined ? 0 : val;\n    this.left = left === undefined ? null : left;\n    this.right = right === undefined ? null : right;\n  }\n}",
  },
  typescript: {
    ListNode: "class ListNode {\n  val: number;\n  next: ListNode | null;\n  constructor(val?: number, next?: ListNode | null) {\n    this.val = val === undefined ? 0 : val;\n    this.next = next === undefined ? null : next;\n  }\n}",
    TreeNode:
      "class TreeNode {\n  val: number;\n  left: TreeNode | null;\n  right: TreeNode | null;\n  constructor(val?: number, left?: TreeNode | null, right?: TreeNode | null) {\n    this.val = val === undefined ? 0 : val;\n    this.left = left === undefined ? null : left;\n    this.right = right === undefined ? null : right;\n  }\n}",
  },
  python: {
    ListNode: "class ListNode:\n    def __init__(self, val=0, next=None):\n        self.val = val\n        self.next = next",
    TreeNode: "class TreeNode:\n    def __init__(self, val=0, left=None, right=None):\n        self.val = val\n        self.left = left\n        self.right = right",
  },
  java: {
    ListNode: "class ListNode {\n    int val;\n    ListNode next;\n    ListNode() {}\n    ListNode(int val) { this.val = val; }\n    ListNode(int val, ListNode next) { this.val = val; this.next = next; }\n}",
    TreeNode:
      "class TreeNode {\n    int val;\n    TreeNode left;\n    TreeNode right;\n    TreeNode() {}\n    TreeNode(int val) { this.val = val; }\n    TreeNode(int val, TreeNode left, TreeNode right) { this.val = val; this.left = left; this.right = right; }\n}",
  },
  cpp: {
    ListNode: "struct ListNode {\n    int val;\n    ListNode *next;\n    ListNode() : val(0), next(nullptr) {}\n    ListNode(int x) : val(x), next(nullptr) {}\n    ListNode(int x, ListNode *next) : val(x), next(next) {}\n};",
    TreeNode:
      "struct TreeNode {\n    int val;\n    TreeNode *left;\n    TreeNode *right;\n    TreeNode() : val(0), left(nullptr), right(nullptr) {}\n    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}\n    TreeNode(int x, TreeNode *left, TreeNode *right) : val(x), left(left), right(right) {}\n};",
  },
  go: { ListNode: "type ListNode struct {\n\tVal  int\n\tNext *ListNode\n}", TreeNode: "type TreeNode struct {\n\tVal   int\n\tLeft  *TreeNode\n\tRight *TreeNode\n}" },
};

/** The starter code of a question with a signature: the function to fill in, and any node type it uses as a comment. */
export function signatureStarter(language: string, s: Signature): string | null {
  if (!NAMES[language]) return null;
  const name = (t: ReturnType) => typeName(language, t);
  const mark = language === "python" ? "#" : "//";
  const nodes = NODES.filter((n) => uses(s, n));
  const head = nodes.length ? `${mark} 已经定义好，可以直接使用：\n${nodes.map((n) => NODE_CODE[language][n].split("\n").map((l) => `${mark} ${l}`).join("\n")).join("\n")}\n` : "";
  const list = (f: (p: Signature["params"][number]) => string) => s.params.map(f).join(", ");
  switch (language) {
    case "javascript":
      return `${head}/**\n${s.params.map((p) => ` * @param {${name(p.type)}} ${p.name}\n`).join("")} * @return {${name(s.returns)}}\n */\nfunction ${s.name}(${list((p) => p.name)}) {\n\n}\n`;
    case "typescript":
      return `${head}function ${s.name}(${list((p) => `${p.name}: ${name(p.type)}`)}): ${name(s.returns)} {\n\n}\n`;
    case "python":
      return `${head}def ${s.name}(${list((p) => `${p.name}: ${name(p.type)}`)}) -> ${name(s.returns)}:\n    pass\n`;
    case "java":
      return `${head}class Solution {\n    public ${name(s.returns)} ${s.name}(${list((p) => `${name(p.type)} ${p.name}`)}) {\n\n    }\n}\n`;
    case "cpp":
      return `${head}class Solution {\npublic:\n    ${name(s.returns)} ${s.name}(${list((p) => `${name(p.type)}${p.type.endsWith("[]") ? "&" : ""} ${p.name}`)}) {\n\n    }\n};\n`;
    default:
      return `${head}func ${s.name}(${list((p) => `${p.name} ${name(p.type)}`)})${s.returns === "void" ? "" : ` ${name(s.returns)}`} {\n\n}\n`;
  }
}

// ---------------------------------------------------------------------------
// The program around an answer
// ---------------------------------------------------------------------------

/** What the answer is judged by, in the order it is printed after the marker (coding-function.ts). */
const MARK = "\\n\\036ZL-RESULT\\036";
/** A chain or tree with more nodes than this goes round in a circle. */
const MAX_NODES = 100_000;
const CYCLE = "结果里的链表或二叉树有环";

/** Without comments and text, so a name in a comment does not count as a definition. */
const bare = (language: string, code: string) =>
  language === "python"
    ? code.replace(/("""|''')[\s\S]*?\1|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*/g, " ")
    : code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, " ");
const missingNodes = (language: string, code: string) => NODES.filter((n) => !new RegExp(`\\b(?:class|struct|type|function|interface)\\s+${n}\\b`).test(bare(language, code)));

export type TypedProgram = {
  code: string;
  /** Lines of ours before the learner's first one. */
  before: number;
};

const PY_BEFORE = (code: string) =>
  // One line, so messages are off by one line only (see ownLines).
  `exec(${JSON.stringify(["from typing import *", "import collections, heapq, bisect, math, functools, itertools, string, re, random, operator", "from collections import *", "from functools import *", "from itertools import *", "from heapq import *", "from bisect import *", "from math import inf", ...missingNodes("python", code).map((n) => NODE_CODE.python[n])].join("\n"))})\n`;

function pythonProgram(s: Signature): string {
  return `

def __zl_typed(args):
    from collections import deque
    types, ret = ${JSON.stringify(s.params.map((p) => p.type))}, ${JSON.stringify(s.returns)}
    def give(t, v):
        if t == "ListNode":
            head = None
            for x in reversed(v or []):
                head = ListNode(x, head)
            return head
        if t == "TreeNode":
            if not v:
                return None
            root, rest = TreeNode(v[0]), deque(v[1:])
            level = deque([root])
            while rest:
                node = level.popleft()
                for side in ("left", "right"):
                    x = rest.popleft() if rest else None
                    if x is not None:
                        child = TreeNode(x)
                        setattr(node, side, child)
                        level.append(child)
            return root
        if t == "ListNode[]":
            return [give("ListNode", x) for x in v]
        return float(v) if t == "double" else v
    def take(t, v):
        out = []
        if t == "ListNode":
            while v is not None:
                out.append(v.val)
                v = v.next
                if len(out) > ${MAX_NODES}:
                    raise ValueError("${CYCLE}")
            return out
        if t == "TreeNode":
            level = deque([v])
            while level:
                node = level.popleft()
                out.append(None if node is None else node.val)
                if node is not None:
                    level.extend((node.left, node.right))
                if len(out) > ${MAX_NODES}:
                    raise ValueError("${CYCLE}")
            while out and out[-1] is None:
                out.pop()
            return out
        if t == "ListNode[]":
            return [take("ListNode", x) for x in v or []]
        return v
    args = [give(t, v) for t, v in zip(types, args)]
    call = globals().get("${s.name}") or (getattr(Solution(), "${s.name}", None) if "Solution" in globals() else None)
    if call is None:
        raise NameError("没有找到函数 ${s.name}，请保留题目给出的函数名")
    value = call(*args)
    return take(types[0], args[0]) if ret == "void" else take(ret, value)
`;
}

function scriptProgram(s: Signature, code: string, ts: boolean): string {
  const any = ts ? ": any" : "";
  return `
${missingNodes("javascript", code).map((n) => NODE_CODE[ts ? "typescript" : "javascript"][n]).join("\n")}
async function __zlTyped(call${any}, args${any}) {
  const types = ${JSON.stringify(s.params.map((p) => p.type))}, ret${ts ? ": string" : ""} = ${JSON.stringify(s.returns)};
  const give = (t${ts ? ": string" : ""}, v${any})${any} => {
    if (t === "ListNode") return (v || []).reduceRight((next${any}, x${any}) => new ListNode(x, next), null);
    if (t === "ListNode[]") return v.map((x${any}) => give("ListNode", x));
    if (t !== "TreeNode") return v;
    if (!v || !v.length) return null;
    const root${any} = new TreeNode(v[0]), level = [root];
    for (let i = 1, k = 0; i < v.length; k++)
      for (const side of ["left", "right"]) {
        const x = i < v.length ? v[i++] : null;
        if (x !== null) level.push(((level[k]${ts ? " as any" : ""})[side] = new TreeNode(x)));
      }
    return root;
  };
  const take = (t${ts ? ": string" : ""}, v${any})${any} => {
    const out${ts ? ": any[]" : ""} = [];
    if (t === "ListNode[]") return (v || []).map((x${any}) => take("ListNode", x));
    if (t === "ListNode") for (; v; v = v.next) {
      if (out.push(v.val) > ${MAX_NODES}) throw new Error("${CYCLE}");
    }
    else if (t === "TreeNode") {
      const level = [v];
      for (let k = 0; k < level.length; k++) {
        const node = level[k];
        if (out.push(node ? node.val : null) > ${MAX_NODES}) throw new Error("${CYCLE}");
        if (node) level.push(node.left, node.right);
      }
      while (out.length && out[out.length - 1] === null) out.pop();
    } else return v;
    return out;
  };
  const given = args.map((v${any}, i${any}) => give(types[i], v));
  const value = await call(...given);
  return ret === "void" ? take(types[0], given[0]) : take(ret, value);
}
`;
}

const JAVA_BEFORE = "import java.util.*;import java.util.function.*;import java.util.stream.*;";

function javaProgram(s: Signature, code: string): string {
  const helpers = new Map<string, string>();
  const read = (type: string): string => {
    if (type === "int") return "Integer.parseInt(t())";
    if (type === "long") return "Long.parseLong(t())";
    if (type === "double") return "Double.parseDouble(t())";
    if (type === "bool") return 't().equals("1")';
    if (type === "char") return "(char) Integer.parseInt(t())";
    if (type === "string") return "s()";
    if (type === "ListNode") return "list()";
    if (type === "TreeNode") return "tree()";
    const item = type.slice(0, -2);
    const fn = `r${type.replace(/\[\]/g, "s")}`;
    if (!helpers.has(type)) {
      const value = read(item);
      const of = typeName("java", item as ValueType);
      const base = of.replace(/\[\]/g, "");
      helpers.set(type, `    static ${of}[] ${fn}() { int n = Integer.parseInt(t()); ${of}[] a = new ${base}[n]${of.slice(base.length)}; for (int i = 0; i < n; i++) a[i] = ${value}; return a; }`);
    }
    return `${fn}()`;
  };
  const args = s.params.map((p, i) => `        ${typeName("java", p.type)} a${i} = ${read(p.type)};`).join("\n");
  const call = `new Solution().${s.name}(${s.params.map((_, i) => `a${i}`).join(", ")})`;
  return `
${missingNodes("java", code).map((n) => NODE_CODE.java[n]).join("\n")}
public class Main {
    static StringTokenizer in;
    static String t() { return in.nextToken(); }
    static String s() {
        String h = t();
        byte[] b = new byte[h.length() / 2];
        for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(h.substring(1 + 2 * i, 3 + 2 * i), 16);
        return new String(b, java.nio.charset.StandardCharsets.UTF_8);
    }
    static ListNode list() {
        ListNode head = new ListNode(0), at = head;
        for (int n = Integer.parseInt(t()); n > 0; n--) { at.next = new ListNode(Integer.parseInt(t())); at = at.next; }
        return head.next;
    }
    static TreeNode tree() {
        int n = Integer.parseInt(t());
        if (n == 0) return null;
        TreeNode root = new TreeNode(Integer.parseInt(t()));
        ArrayDeque<TreeNode> level = new ArrayDeque<>();
        level.add(root);
        for (int i = 1; i < n;) {
            TreeNode node = level.poll();
            for (int side = 0; side < 2 && i < n; side++, i++) {
                String v = t();
                if (v.equals("n")) continue;
                TreeNode child = new TreeNode(Integer.parseInt(v));
                if (side == 0) node.left = child; else node.right = child;
                level.add(child);
            }
        }
        return root;
    }
${[...helpers.values()].join("\n")}
    static void quote(String v, StringBuilder o) {
        o.append('"');
        for (char c : v.toCharArray()) {
            if (c == '"' || c == '\\\\') o.append('\\\\').append(c);
            else if (c < 32) o.append(String.format("\\\\u%04x", (int) c));
            else o.append(c);
        }
        o.append('"');
    }
    static void put(Object v, StringBuilder o) {
        if (v instanceof String || v instanceof Character) quote(v.toString(), o);
        else if (v instanceof Double && (((Double) v).isNaN() || ((Double) v).isInfinite())) quote(v.toString(), o);
        else if (v instanceof ListNode) {
            int n = 0;
            o.append('[');
            for (ListNode x = (ListNode) v; x != null; x = x.next) {
                if (++n > ${MAX_NODES}) throw new IllegalStateException("${CYCLE}");
                o.append(n > 1 ? "," : "").append(x.val);
            }
            o.append(']');
        } else if (v instanceof TreeNode) {
            ArrayList<TreeNode> level = new ArrayList<>();
            level.add((TreeNode) v);
            int last = 0;
            for (int i = 0; i < level.size(); i++) {
                if (i > ${MAX_NODES}) throw new IllegalStateException("${CYCLE}");
                TreeNode x = level.get(i);
                if (x == null) continue;
                last = i;
                level.add(x.left);
                level.add(x.right);
            }
            o.append('[');
            for (int i = 0; i <= last; i++) o.append(i > 0 ? "," : "").append(level.get(i) == null ? "null" : String.valueOf(level.get(i).val));
            o.append(']');
        } else if (v != null && (v.getClass().isArray() || v instanceof Collection)) {
            Object a = v instanceof Collection ? ((Collection<?>) v).toArray() : v;
            o.append('[');
            for (int i = 0, n = java.lang.reflect.Array.getLength(a); i < n; i++) {
                if (i > 0) o.append(',');
                Object x = java.lang.reflect.Array.get(a, i);
                if (x == null && ${s.returns === "ListNode[]"}) o.append("[]"); else put(x, o);
            }
            o.append(']');
        } else o.append(v);
    }
    public static void main(String[] args) throws Exception {
        in = new StringTokenizer(new String(System.in.readAllBytes(), "US-ASCII"));
${args}
${s.returns === "void" ? `        ${call};\n        Object value = a0;` : `        Object value = ${call};`}
        StringBuilder o = new StringBuilder("${MARK}");
        if (value == null && ${NODES.includes((s.returns === "void" ? s.params[0].type : s.returns) as never)}) o.append("[]"); else put(value, o);
        System.out.flush();
        java.io.PrintStream out = new java.io.PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), false, "UTF-8");
        out.print(o.append('\\n'));
        out.flush();
        System.exit(0);
    }
}
`;
}

function cppProgram(s: Signature): string {
  const read = (type: ValueType) => `__zl::read<${typeName("cpp", type)}>()`;
  const call = `Solution().${s.name}(${s.params.map((_, i) => `a${i}`).join(", ")})`;
  return `
#line 1 "judge"
namespace __zl {
template <class T> struct in {};
template <class T> T read() { return in<T>::get(); }
inline string token() { string s; cin >> s; return s; }
template <> struct in<int> { static int get() { return stoi(token()); } };
template <> struct in<long long> { static long long get() { return stoll(token()); } };
template <> struct in<double> { static double get() { return strtod(token().c_str(), nullptr); } };
template <> struct in<bool> { static bool get() { return token() == "1"; } };
template <> struct in<char> { static char get() { return (char)stoi(token()); } };
template <> struct in<string> { static string get() { string h = token(), s; for (size_t i = 1; i + 1 < h.size(); i += 2) s += (char)stoi(h.substr(i, 2), nullptr, 16); return s; } };
template <class T> struct in<vector<T>> { static vector<T> get() { int n = stoi(token()); vector<T> v; v.reserve(n); while (n--) v.push_back(read<T>()); return v; } };
template <> struct in<ListNode*> { static ListNode* get() { ListNode *head = nullptr, **at = &head; for (int n = stoi(token()); n--; at = &(*at)->next) { *at = new ListNode(stoi(token())); (*at)->next = nullptr; } return head; } };
template <> struct in<TreeNode*> { static TreeNode* get() {
  int n = stoi(token());
  if (!n) return nullptr;
  TreeNode* root = new TreeNode(stoi(token()));
  queue<TreeNode*> level; level.push(root);
  for (int i = 1; i < n;) {
    TreeNode* node = level.front(); level.pop();
    for (int side = 0; side < 2 && i < n; side++, i++) {
      string v = token();
      if (v == "n") continue;
      TreeNode* child = new TreeNode(stoi(v));
      (side ? node->right : node->left) = child; level.push(child);
    }
  }
  return root;
} };
[[noreturn]] inline void cycle() { cerr << "${CYCLE}" << endl; exit(1); }
inline void put(string& o, bool v) { o += v ? "true" : "false"; }
inline void put(string& o, int v) { o += to_string(v); }
inline void put(string& o, long v) { o += to_string(v); }
inline void put(string& o, long long v) { o += to_string(v); }
inline void put(string& o, unsigned v) { o += to_string(v); }
inline void put(string& o, unsigned long v) { o += to_string(v); }
inline void put(string& o, unsigned long long v) { o += to_string(v); }
inline void put(string& o, double v) { if (v != v) { o += "\\"NaN\\""; return; } if (v - v != 0) { o += v > 0 ? "\\"Infinity\\"" : "\\"-Infinity\\""; return; } char b[40]; for (int p = 15; p <= 17; p++) { snprintf(b, sizeof b, "%.*g", p, v); if (strtod(b, nullptr) == v) break; } o += b; }
inline void put(string& o, const string& v) { o += '"'; for (unsigned char c : v) { if (c == '"' || c == '\\\\') { o += '\\\\'; o += (char)c; } else if (c < 32) { char b[8]; snprintf(b, sizeof b, "\\\\u%04x", c); o += b; } else o += (char)c; } o += '"'; }
inline void put(string& o, char v) { put(o, string(1, v)); }
inline void put(string& o, ListNode* v) { int n = 0; o += '['; for (; v; v = v->next) { if (++n > ${MAX_NODES}) cycle(); if (n > 1) o += ','; o += to_string(v->val); } o += ']'; }
inline void put(string& o, TreeNode* v) {
  vector<TreeNode*> level{v}; size_t end = 0;
  for (size_t i = 0; i < level.size(); i++) { if (i > ${MAX_NODES}) cycle(); TreeNode* x = level[i]; if (x) { end = i + 1; level.push_back(x->left); level.push_back(x->right); } }
  o += '['; for (size_t i = 0; i < end; i++) { if (i) o += ','; o += level[i] ? to_string(level[i]->val) : "null"; } o += ']';
}
template <class T> void put(string& o, const vector<T>& v) { o += '['; for (size_t i = 0; i < v.size(); i++) { if (i) o += ','; put(o, static_cast<T>(v[i])); } o += ']'; }
}
int main() {
${s.params.map((p, i) => `  auto a${i} = ${read(p.type)};`).join("\n")}
${s.returns === "void" ? `  ${call};\n  auto& value = a0;` : `  auto value = ${call};`}
  string o = "${MARK}";
  __zl::put(o, value);
  o += '\\n';
  cout << flush; fflush(stdout);
  fwrite(o.data(), 1, o.size(), stdout); fflush(stdout);
  _Exit(0);
}
`;
}
const cppBefore = (code: string) => `#include <bits/stdc++.h>\nusing namespace std;\n${missingNodes("cpp", code).map((n) => NODE_CODE.cpp[n]).join("\n")}\n#line 1 "main.cpp"\n`;

/** Packages an answer in Go may use without importing them, and what tells that it does. */
const GO_PACKAGES: [path: string, used: RegExp][] = [
  ...["sort", "strings", "strconv", "math", "fmt", "unicode", "bytes", "errors", "slices", "maps", "cmp"].map((p): [string, RegExp] => [p, new RegExp(`\\b${p}\\.[A-Z]`)]),
  ["math/bits", /\bbits\.[A-Z]/],
  ["math/rand", /\brand\.[A-Z]/],
  ["container/heap", /\bheap\.(?:Init|Push|Pop|Fix|Remove|Interface)\b/],
  ["container/list", /\blist\.(?:New|List|Element)\b/],
];
function goBefore(code: string): string {
  const text = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, " ");
  const own = GO_PACKAGES.filter(([path, used]) => used.test(bare("go", code)) && !text.includes(`"${path}"`)).map(([path]) => `"${path}"`);
  // On one line with the learner's first, so every line keeps its number.
  return `package main;import(${['__zlbufio "bufio"', '__zlos "os"', '__zlstrconv "strconv"', ...own].join(";")});`;
}

function goProgram(s: Signature, code: string): string {
  const helpers = new Map<string, string>();
  const read = (type: string): string => {
    const named: Record<string, string> = { int: "__zlInt()", long: "int64(__zlInt())", double: "__zlFloat()", bool: '__zlToken() == "1"', char: "byte(__zlInt())", string: "__zlText()", ListNode: "__zlList()", TreeNode: "__zlTree()" };
    if (named[type]) return named[type];
    const item = type.slice(0, -2);
    const fn = `__zl${type.replace(/\[\]/g, "s")}`;
    if (!helpers.has(type)) helpers.set(type, `func ${fn}() ${typeName("go", type as ValueType)} { a := make(${typeName("go", type as ValueType)}, __zlInt()); for i := range a { a[i] = ${read(item)} }; return a }`);
    return `${fn}()`;
  };
  // Only what the question's types need: the fewer packages, the sooner it is compiled.
  const writers = new Map<string, string>();
  const writer = (type: string): string => {
    const fn = `__zlPut${type.replace(/\[\]/g, "s")}`;
    if (writers.has(type)) return fn;
    writers.set(type, "");
    const go = typeName("go", type as ValueType);
    const nodes = (each: string) => `func ${fn}(v ${go}) string {\n\to := []byte{'['}\n${each}\n\treturn string(append(o, ']'))\n}`;
    writers.set(
      type,
      type.endsWith("[]")
        ? nodes(`\tfor i, x := range v { if i > 0 { o = append(o, ',') }; o = append(o, ${writer(type.slice(0, -2))}(x)...) }`)
        : type === "ListNode"
          ? nodes(`\tfor n := 0; v != nil; v = v.Next { if n++; n > ${MAX_NODES} { panic("${CYCLE}") } else if n > 1 { o = append(o, ',') }; o = __zlstrconv.AppendInt(o, int64(v.Val), 10) }`)
          : type === "TreeNode"
            ? nodes(
                `\tlevel, end := []*TreeNode{v}, 0\n\tfor i := 0; i < len(level); i++ { if i > ${MAX_NODES} { panic("${CYCLE}") }; if x := level[i]; x != nil { end = i + 1; level = append(level, x.Left, x.Right) } }\n` +
                  `\tfor i, x := range level[:end] { if i > 0 { o = append(o, ',') }; if x == nil { o = append(o, "null"...) } else { o = __zlstrconv.AppendInt(o, int64(x.Val), 10) } }`,
              )
            : type === "string" || type === "char"
              ? `func ${fn}(v ${go}) string {\n\to := []byte{'"'}\n\tfor _, c := range []byte(string(${type === "char" ? "rune(v)" : "v"})) { if c == '"' || c == '\\\\' { o = append(o, '\\\\', c) } else if c < 32 { o = append(o, "\\\\u00"...); o = append(o, "0123456789abcdef"[c>>4], "0123456789abcdef"[c&15]) } else { o = append(o, c) } }\n\treturn string(append(o, '"'))\n}`
              : type === "double"
                ? `func ${fn}(v float64) string { if v != v { return "\\"NaN\\"" }; if v-v != 0 { if v > 0 { return "\\"Infinity\\"" }; return "\\"-Infinity\\"" }; return __zlstrconv.FormatFloat(v, 'g', -1, 64) }`
                : type === "bool"
                  ? `func ${fn}(v bool) string { return __zlstrconv.FormatBool(v) }`
                  : `func ${fn}(v ${go}) string { return __zlstrconv.FormatInt(int64(v), 10) }`,
    );
    return fn;
  };
  const write = `${writer(s.returns === "void" ? s.params[0].type : s.returns)}(value)`;
  const args = s.params.map((p, i) => `\ta${i} := ${read(p.type)}`).join("\n");
  const call = `${s.name}(${s.params.map((_, i) => `a${i}`).join(", ")})`;
  return `
//line judge.go:1
${missingNodes("go", code).map((n) => NODE_CODE.go[n]).join("\n")}
var __zlIn *__zlbufio.Scanner
func __zlToken() string { __zlIn.Scan(); return __zlIn.Text() }
func __zlInt() int { n, _ := __zlstrconv.ParseInt(__zlToken(), 10, 64); return int(n) }
func __zlFloat() float64 { f, _ := __zlstrconv.ParseFloat(__zlToken(), 64); return f }
func __zlText() string {
	h := __zlToken()[1:]
	b := make([]byte, len(h)/2)
	for i := range b { n, _ := __zlstrconv.ParseUint(h[2*i:2*i+2], 16, 8); b[i] = byte(n) }
	return string(b)
}
func __zlList() *ListNode {
	head := &ListNode{}
	at := head
	for n := __zlInt(); n > 0; n-- { at.Next = &ListNode{Val: __zlInt()}; at = at.Next }
	return head.Next
}
func __zlTree() *TreeNode {
	n := __zlInt()
	if n == 0 { return nil }
	root := &TreeNode{Val: __zlInt()}
	level := []*TreeNode{root}
	for i := 1; i < n; {
		node := level[0]
		level = level[1:]
		for side := 0; side < 2 && i < n; side++ {
			i++
			v := __zlToken()
			if v == "n" { continue }
			x, _ := __zlstrconv.Atoi(v)
			child := &TreeNode{Val: x}
			if side == 0 { node.Left = child } else { node.Right = child }
			level = append(level, child)
		}
	}
	return root
}
${[...helpers.values()].join("\n")}
${[...writers.values()].join("\n")}
func main() {
	__zlIn = __zlbufio.NewScanner(__zlos.Stdin)
	__zlIn.Buffer(make([]byte, 65536), 1<<20)
	__zlIn.Split(__zlbufio.ScanWords)
${args}
${s.returns === "void" ? `\t${call}\n\tvalue := a0` : `\tvalue := ${call}`}
	__zlos.Stdout.WriteString("${MARK}" + ${write} + "\\n")
	__zlos.Exit(0)
}
`;
}

/**
 * The learner's code with what a question with a signature adds around it. For JavaScript,
 * TypeScript and Python the function harness (coding-function.ts) still goes after it; for the
 * others this is the whole program.
 */
export function typedProgram(language: string, s: Signature, code: string, target: "browser" | "server"): TypedProgram {
  switch (language) {
    case "python":
      return { code: PY_BEFORE(code) + code + pythonProgram(s), before: 1 };
    case "java":
      return { code: JAVA_BEFORE + code.replace(/\bpublic\s+(?=(?:final\s+)?class\s+Solution\b)/, (m) => " ".repeat(m.length)) + javaProgram(s, code), before: 0 };
    case "cpp":
      return { code: cppBefore(code) + code + cppProgram(s), before: 0 };
    case "go":
      return { code: goBefore(code) + code.replace(/^\s*package\s+main\b;?/, (m) => m.replace(/\S/g, " ")) + goProgram(s, code), before: 0 };
    default:
      // In the browser TypeScript is JavaScript by now.
      return { code: `${code}\n${scriptProgram(s, code, language === "typescript" && target === "server")}`, before: 0 };
  }
}

/** A compiler's or program's message, with the places and lines of the learner's own code only. */
export function ownLines(language: string, message: string): string {
  if (language === "python") return message.replace(/(File "(?:[^"]*\/)?main\.py", line )(\d+)/g, (_, at: string, n: string) => at + Math.max(1, Number(n) - 1)).replace(/(\(main\.py, line )(\d+)\)/g, (_, at: string, n: string) => `${at}${Math.max(1, Number(n) - 1)})`);
  if (language === "java") {
    const lines = message.replace(/\n\s+at Main\.[^\n]*/g, "").split("\n");
    return lines
      .map((l, i) => (l.startsWith(JAVA_BEFORE) ? l.slice(JAVA_BEFORE.length) : lines[i - 1]?.startsWith(JAVA_BEFORE) && /^\s*\^/.test(l) ? l.slice(Math.min(JAVA_BEFORE.length, l.indexOf("^"))) : l))
      .join("\n");
  }
  if (language === "go") return message.replace(/\ngoroutine \d+ \[running\]:[\s\S]*$/, (trace) => trace.split("\n").reduce<string[]>((kept, l, i, all) => (/^(?:main\.main|runtime\.|panic\()|judge\.go:/.test(l.trim()) || (/^\t/.test(l) && /^(?:main\.main|runtime\.|panic\()/.test(all[i - 1] ?? "")) ? kept : [...kept, l]), []).join("\n"));
  return message;
}

/** The type a written value suggests; null when it does not say (an empty list, null). */
function suggestedType(v: Literal): ValueType | null {
  if (v.t === "num") return !/^-?\d+$/.test(v.raw) ? "double" : Math.abs(Number(v.raw)) > 2 ** 31 - 1 ? "long" : "int";
  if (v.t === "bool") return "bool";
  if (v.t === "str") return "string";
  if (v.t === "null") return null;
  const items = v.items.map(suggestedType).filter((t) => t !== null);
  if (!items.length) return "int[]";
  const wide = (["string", "double", "long"] as const).find((t) => items.some((x) => x.startsWith(t)));
  const item = wide ? items.find((x) => x.startsWith(wide))! : items[0];
  const type = `${item}[]`;
  return (VALUE_TYPES as readonly string[]).includes(type) ? (type as ValueType) : null;
}

/**
 * A signature to start from, read off what the question has already: the first case's call and
 * expected value, and the parameter names in its starter code. The author checks it.
 */
export function suggestSignature(sample: { stdin: string; expected: string } | undefined, starter: string): Signature {
  const name = /^\s*([A-Za-z]\w*)\s*\(/.exec(sample?.stdin ?? "")?.[1] ?? /(?:function|def|func)\s+([A-Za-z]\w*)\s*\(/.exec(starter)?.[1] ?? "";
  const named = name ? new RegExp(`\\b${name}\\b\\s*(?:=\\s*(?:async\\s*)?(?:function\\s*)?)?\\(([^)]*)\\)`).exec(starter)?.[1].split(",").map((p) => /[A-Za-z]\w*/.exec(p)?.[0] ?? "").filter((p) => p && p !== "self") : undefined;
  const base: Signature = { ...EMPTY_SIGNATURE, name };
  try {
    const args = new Reader(sample?.stdin ?? "").call(name);
    base.params = args.slice(0, MAX_PARAMS).map((a, i) => ({ name: named?.[i] ?? (args.length === 1 ? (a.t === "arr" ? "nums" : a.t === "str" ? "s" : "n") : `arg${i + 1}`), type: suggestedType(a) ?? "int" }));
    base.returns = suggestedType(new Reader(sample?.expected ?? "").value()) ?? "int";
  } catch (e) {
    if (!(e instanceof CallProblem)) throw e;
    if (named?.length) base.params = named.slice(0, MAX_PARAMS).map((n) => ({ name: n, type: "int" }));
  }
  return base;
}
