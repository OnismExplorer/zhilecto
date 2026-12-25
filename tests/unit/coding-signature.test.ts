import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { functionLanguages, prepareAnswer, sameValue } from "@/lib/coding-function";
import { answerForm, judgeRoute, languagesFor, starterFor } from "@/lib/coding-languages";
import { callInput, caseProblem, exampleCall, ownLines, signatureSchema, signatureStarter, suggestSignature, VALUE_TYPES, type Signature } from "@/lib/coding-signature";
import { programOutput } from "@/lib/coding-task";
import { GENERATOR_LANGUAGES, generatorLanguages, generatorTemplate } from "@/lib/random-tests";
import { questionInput } from "@/lib/validation/schemas";
import { CODING_LANGUAGES } from "@/lib/question-types";

const sign = (returns: Signature["returns"], ...params: [string, Signature["params"][number]["type"]][]): Signature => ({ name: "f", params: params.map(([name, type]) => ({ name, type })), returns });
const twoSum: Signature = { name: "twoSum", params: [{ name: "nums", type: "int[]" }, { name: "target", type: "int" }], returns: "int[]" };

describe("a declared signature", () => {
  it("takes names every language accepts", () => {
    expect(signatureSchema.safeParse(twoSum).success).toBe(true);
    for (const bad of [
      { ...twoSum, name: "" }, { ...twoSum, name: "two sum" }, { ...twoSum, name: "class" }, { ...twoSum, name: "func" }, { ...twoSum, name: "__zl" },
      { ...twoSum, params: [{ name: "a", type: "int" }, { name: "a", type: "int" }] }, { ...twoSum, params: [{ name: "a", type: "map" }] },
      { ...twoSum, params: [], returns: "void" },
    ]) expect(signatureSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("opens Java, C++ and Go, on the judge service only", () => {
    expect(languagesFor({ style: "function" }, CODING_LANGUAGES)).toEqual(["javascript", "typescript", "python"]);
    expect(languagesFor({ style: "function", signature: twoSum }, CODING_LANGUAGES)).toEqual(["javascript", "typescript", "python", "java", "cpp", "go"]);
    const q = { style: "function", signature: twoSum } as const;
    expect(judgeRoute("server", "java", ["java"], q)).toBe("server");
    expect(judgeRoute("browser", "java", [], q)).toBeNull();
    expect(judgeRoute("browser", "python", [], q)).toBe("browser");
  });

  it("gives every language its starter; the author's own replaces the default language's", () => {
    for (const language of functionLanguages(twoSum)) expect(starterFor(language, { ...{ style: "function" as const, signature: twoSum }, language: "python", starter: "" })).toBe(signatureStarter(language, twoSum));
    expect(signatureStarter("java", twoSum)).toContain("public int[] twoSum(int[] nums, int target)");
    expect(signatureStarter("cpp", twoSum)).toContain("vector<int> twoSum(vector<int>& nums, int target)");
    expect(signatureStarter("go", twoSum)).toContain("func twoSum(nums []int, target int) []int");
    expect(signatureStarter("python", twoSum)).toContain("def twoSum(nums: List[int], target: int) -> List[int]:");
    expect(signatureStarter("go", sign("void", ["head", "ListNode"]))).toMatch(/\/\/ type ListNode struct[\s\S]*func f\(head \*ListNode\) \{/);
    expect(starterFor("python", { language: "python", starter: "# mine", style: "function", signature: twoSum })).toBe("# mine");
  });

  it("says what is wrong with a case", () => {
    const problem = (s: Signature, stdin: string, expected = "") => caseProblem(s, { stdin, expected });
    expect(problem(twoSum, "twoSum([2, 7, 11, 15], 9)", "[0,1]")).toBeNull();
    expect(problem(twoSum, " twoSum( [ ] , -1 ) ;\n", "[]")).toBeNull();
    for (const [call, says] of [
      ["threeSum([1], 2)", "twoSum"], ["twoSum([1])", "参数"], ["twoSum([1], 2, 3)", "参数"], ["twoSum([1], 2.5)", "参数 target：应该是 int"], ["twoSum([1], 3000000000)", "int"],
      ["twoSum([1, 2)", ""], ["twoSum([1], 2) + 1", ""], ["twoSum(new Array(5), 1)", ""], ["", ""], ['twoSum(["1"], 2)', ""],
    ]) expect(problem(twoSum, call), call).toMatch(new RegExp(`^调用无效：[\\s\\S]*${says}`));
    expect(problem(twoSum, "twoSum([1], 2)", "3")).toContain("期望返回值");
    expect(problem(twoSum, "twoSum([1], 2)", "[1] 2")).toContain("期望返回值");
    expect(problem(sign("void", ["nums", "int[]"]), "f([2, 1])", "null")).toContain("nums 被改成的样子");
    // Python's and JavaScript's ways of writing the same values.
    expect(problem(sign("bool", ["s", "string"], ["b", "bool"], ["t", "TreeNode"]), "f('it\\'s', True, [1, None, 2])", "false")).toBeNull();
    for (const type of VALUE_TYPES) expect(problem(sign("int", ["v", type]), exampleCall(sign("int", ["v", type]))), type).toBeNull();
  });

  it("is checked with the question's cases when it is saved, and dropped with the style", () => {
    const q = { type: "coding", prompt: "两数之和", answerMd: "略", answerKey: { language: "java", style: "function", signature: twoSum, samples: [{ stdin: "twoSum([2, 7], 9)", expected: "[0,1]" }] } };
    expect(questionInput.safeParse(q).success).toBe(true);
    const failed = questionInput.safeParse({ ...q, judgeCases: [{ stdin: "twoSum([2, 7], 9)", expected: "[0,1]" }, { stdin: "twoSum(9)", expected: "[0,1]" }] });
    expect(failed.error?.issues[0].message).toMatch(/^隐藏用例 2：调用无效/);
    expect(questionInput.safeParse({ ...q, answerKey: { ...q.answerKey, language: "rust" } }).success).toBe(false);
    const io = questionInput.parse({ ...q, answerKey: { ...q.answerKey, style: "stdio", sqlDialect: "mysql" } });
    expect(JSON.stringify(io.answerKey)).not.toMatch(/signature|sqlDialect/);
  });

  it("is suggested from the question's first case and starter code", () => {
    expect(suggestSignature({ stdin: "twoSum([2, 7, 11, 15], 9)", expected: "[0,1]" }, "function twoSum(nums, target) {\n}")).toEqual(twoSum);
    expect(suggestSignature({ stdin: 'words([["a"], []], 1.5, "x", true)', expected: "3000000000" }, "")).toEqual({ name: "words", params: [{ name: "arg1", type: "string[][]" }, { name: "arg2", type: "double" }, { name: "arg3", type: "string" }, { name: "arg4", type: "bool" }], returns: "long" });
    expect(suggestSignature(undefined, "def solve(self, a: int, b: int) -> int:\n    pass")).toMatchObject({ name: "solve", params: [{ name: "a" }, { name: "b" }] });
    expect(suggestSignature(undefined, "")).toMatchObject({ name: "" });
  });
});

describe("what a program reads and prints", () => {
  it("hands typed values to compiled languages as tokens, text and numbers exactly", () => {
    expect(() => callInput("java", twoSum, "other(1)")).toThrow();
    const tokens = callInput("java", twoSum, "twoSum([2, 7], 9)").trim().split(/\s+/);
    expect(tokens).toEqual(expect.arrayContaining(["2", "7", "9"]));
    expect(callInput("cpp", sign("long", ["n", "long"]), "f(9007199254740993)")).toContain("9007199254740993");
    // Text travels as hex: spaces and line breaks in it cannot shift what follows.
    expect(callInput("go", sign("int", ["s", "string"]), 'f("a b\\n")')).toContain("6120620a");
  });

  it("compares integers beyond a double's precision digit by digit", () => {
    expect(sameValue("9007199254740993", "9007199254740992")).toBe(false);
    expect(sameValue("[9007199254740993]", "[9007199254740993]")).toBe(true);
    expect(sameValue('{"9007199254740993": "9007199254740993"}', '{"9007199254740993":"9007199254740993"}')).toBe(true);
    expect(sameValue("[1e30]", "[1000000000000000019884624838656]")).toBe(true);
  });

  it.each(["javascript", "python"])("%s: calls the function with nodes, and shows nodes and changed arguments", (language) => {
    const run = (s: Signature, code: string, call: string) => {
      const p = prepareAnswer(language, code, { style: "function", signature: s }, "server");
      return execFileSync(language === "python" ? "python3" : "node", [language === "python" ? "-c" : "-e", p.code], { input: p.input(call), encoding: "utf8" });
    };
    const value = (s: Signature, code: string, call: string) => programOutput(run(s, code, call), "function").output;
    const js = language === "javascript";
    expect(value(sign("ListNode", ["head", "ListNode"]), js ? "function f(head) { let p = null; while (head) [head.next, p, head] = [p, head, head.next]; return p; }" : "def f(head):\n    p = None\n    while head:\n        head.next, p, head = p, head, head.next\n    return p", "f([1, 2, 3])")).toBe("[3,2,1]");
    expect(value(sign("int[]", ["root", "TreeNode"]), js ? "const f = (t) => (t ? [...f(t.left), t.val, ...f(t.right)] : []);" : "def f(t):\n    return f(t.left) + [t.val] + f(t.right) if t else []", "f([2, 1, 3])")).toBe("[1,2,3]");
    expect(value(sign("void", ["nums", "int[]"]), js ? "function f(nums) { nums.reverse(); }" : "class Solution:\n    def f(self, nums):\n        nums.reverse()", "f([1, 2])")).toBe("[2,1]");
  });

  it("puts compiler messages back at the learner's own lines", () => {
    expect(ownLines("python", 'File "main.py", line 3, in f')).toContain("line 2");
    expect(ownLines("cpp", "main.cpp:4:1: error: x")).toBe("main.cpp:4:1: error: x");
  });

  it("tells an AI model the form of the answer and of the cases", () => {
    expect(answerForm({ style: "function", signature: twoSum })).toContain("twoSum(nums: int[], target: int) → int[]");
    expect(answerForm({ style: "sql", sqlDialect: "mysql" })).toContain("MySQL");
    expect(answerForm({})).toContain("标准输入");
  });

  it("starts random generators that print calls the signature allows", () => {
    expect(generatorLanguages()).toEqual(GENERATOR_LANGUAGES);
    const s = { ...sign("int", ...VALUE_TYPES.filter((t) => t !== "ListNode[]").slice(0, 8).map((t, i): [string, typeof t] => [`p${i}`, t])) };
    const rest = sign("int", ["t", "TreeNode"], ["l", "ListNode[]"], ["w", "string[][]"], ["c", "char[]"]);
    for (const signature of [s, rest]) {
      const python = execFileSync("python3", ["-c", generatorTemplate("python", "function", undefined, signature)], { input: "7\n", encoding: "utf8" });
      const js = execFileSync("node", ["-e", generatorTemplate("javascript", "function", undefined, signature)], { input: "7\n", encoding: "utf8" });
      for (const call of [python, js]) expect(caseProblem(signature, { stdin: call, expected: "" }), call).toBeNull();
    }
  });
});
