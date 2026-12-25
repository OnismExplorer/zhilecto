import { beforeAll, describe, expect, it } from "vitest";
import { checkDocker, createDockerRunner } from "../../services/judge/docker-runner";
import { tidyMessage } from "@/features/questions/coding-judge";
import { functionLanguages, prepareAnswer } from "@/lib/coding-function";
import { signatureStarter, type Signature } from "@/lib/coding-signature";
import { outputMatches, programOutput } from "@/lib/coding-task";

/** Function-style questions with a signature, and SQL questions for MySQL, in the real judge image. */
const image = process.env.JUDGE_LOCAL_IMAGE ?? "zhilecto-judge-local:1";
const { execute } = createDockerRunner({ image });
const limits = { cpuSeconds: 2, wallSeconds: 5, memoryKb: 256_000, comparison: "tokens" as const };
beforeAll(() => checkDocker(image), 30_000);

async function answer(language: string, signature: Signature, code: string, calls: string[]) {
  const p = prepareAnswer(language, code, { style: "function", signature }, "server");
  const outcomes = await execute({ questionId: "q", language, code: p.code }, { ...limits, languages: { [language]: 1 }, cases: calls.map((c) => ({ stdin: p.input(c), expected: "" })) });
  return outcomes.map((o) => ({ ...o, ...programOutput(o.stdout ?? "", "function"), message: tidyMessage(p.message(o.message ?? "")) }));
}
type Tested = { signature: Signature; cases: [call: string, expected: string][]; code: Record<string, string> };

const ECHO: Record<string, (type: string) => string> = {
  javascript: () => "var same = function(v) { console.log('seen'); return v; };",
  typescript: () => "export function same(v: any): any { console.log('seen'); return v; }",
  python: () => "class Solution:\n    def same(self, v: List[int]) -> Optional[int]:\n        print('seen')\n        return v",
  java: (t) => `public class Solution { public ${t} same(${t} v) { System.out.println("seen"); return v; } }`,
  cpp: (t) => `class Solution { public: ${t} same(${t} v) { cout << "seen" << endl; return v; } };`,
  go: (t) => `func same(v ${t}) ${t} { fmt.Println("seen"); return v }`,
};
/** Every type there and back: what is given is what is read, and is printed as it was written. */
const VALUES: [Signature["params"][number]["type"], string, { java: string; cpp: string; go: string }][] = [
  ["int", "-2147483648", { java: "int", cpp: "int", go: "int" }],
  ["long", "9007199254740993", { java: "long", cpp: "long long", go: "int64" }],
  ["double", "0.1", { java: "double", cpp: "double", go: "float64" }],
  ["bool", "true", { java: "boolean", cpp: "bool", go: "bool" }],
  ["char", '"\\""', { java: "char", cpp: "char", go: "byte" }],
  ["string", '"中文 😀 \\"\\\\\\n<b>&"', { java: "String", cpp: "string", go: "string" }],
  ["int[]", "[]", { java: "int[]", cpp: "vector<int>", go: "[]int" }],
  ["bool[]", "[true,false]", { java: "boolean[]", cpp: "vector<bool>", go: "[]bool" }],
  ["string[][]", '[["a",""],[],["b c"]]', { java: "String[][]", cpp: "vector<vector<string>>", go: "[][]string" }],
  ["char[][]", '[["a","1"],["."," "]]', { java: "char[][]", cpp: "vector<vector<char>>", go: "[][]byte" }],
  ["double[]", "[1.5,-2,1e30]", { java: "double[]", cpp: "vector<double>", go: "[]float64" }],
  ["ListNode", "[1,2,3]", { java: "ListNode", cpp: "ListNode*", go: "*ListNode" }],
  ["ListNode", "[]", { java: "ListNode", cpp: "ListNode*", go: "*ListNode" }],
  ["TreeNode", "[5,4,8,11,null,13,4,7,2,null,null,null,1]", { java: "TreeNode", cpp: "TreeNode*", go: "*TreeNode" }],
  ["TreeNode", "[]", { java: "TreeNode", cpp: "TreeNode*", go: "*TreeNode" }],
  ["ListNode[]", "[[1],[],[2,3]]", { java: "ListNode[]", cpp: "vector<ListNode*>", go: "[]*ListNode" }],
];

const TWO_SUM: Tested = {
  signature: { name: "twoSum", params: [{ name: "nums", type: "int[]" }, { name: "target", type: "int" }], returns: "int[]" },
  cases: [["twoSum([2, 7, 11, 15], 9)", "[0,1]"], ["twoSum([3, 3], 6)", "[0,1]"], ["twoSum([1, 2], 9)", "[]"]],
  code: {
    javascript: "function twoSum(nums, target) { const at = new Map(); for (let i = 0; i < nums.length; i++) { if (at.has(target - nums[i])) return [at.get(target - nums[i]), i]; at.set(nums[i], i); } return []; }",
    typescript: "function twoSum(nums: number[], target: number): number[] { const at = new Map<number, number>(); for (let i = 0; i < nums.length; i++) { if (at.has(target - nums[i])) return [at.get(target - nums[i])!, i]; at.set(nums[i], i); } return []; }",
    python: "def twoSum(nums: List[int], target: int) -> List[int]:\n    at = {}\n    for i, x in enumerate(nums):\n        if target - x in at:\n            return [at[target - x], i]\n        at[x] = i\n    return []",
    java: "class Solution {\n  public int[] twoSum(int[] nums, int target) {\n    Map<Integer, Integer> at = new HashMap<>();\n    for (int i = 0; i < nums.length; i++) { if (at.containsKey(target - nums[i])) return new int[]{at.get(target - nums[i]), i}; at.put(nums[i], i); }\n    return new int[0];\n  }\n}",
    cpp: "class Solution {\npublic:\n  vector<int> twoSum(vector<int>& nums, int target) {\n    unordered_map<int, int> at;\n    for (int i = 0; i < (int)nums.size(); i++) { if (at.count(target - nums[i])) return {at[target - nums[i]], i}; at[nums[i]] = i; }\n    return {};\n  }\n};",
    go: "package main\n\nfunc twoSum(nums []int, target int) []int {\n\tat := map[int]int{}\n\tfor i, x := range nums {\n\t\tif j, ok := at[target-x]; ok { return []int{j, i} }\n\t\tat[x] = i\n\t}\n\treturn nil\n}",
  },
};
const ROTATE: Tested = {
  signature: { name: "sortAll", params: [{ name: "nums", type: "int[]" }], returns: "void" },
  cases: [["sortAll([3, 1, 2])", "[1,2,3]"]],
  code: {
    javascript: "const sortAll = (nums) => { nums.sort((a, b) => a - b); };",
    typescript: "function sortAll(nums: number[]): void { nums.sort((a, b) => a - b); }",
    python: "def sortAll(nums):\n    nums.sort()",
    java: "class Solution { public void sortAll(int[] nums) { Arrays.sort(nums); } }",
    cpp: "class Solution { public: void sortAll(vector<int>& nums) { sort(nums.begin(), nums.end()); } };",
    go: "func sortAll(nums []int) { sort.Ints(nums) }",
  },
};

describe("function-style questions with a signature", () => {
  it.each(functionLanguages(true))("%s: solves, changes in place, and gives every type back as it came", async (language) => {
    for (const t of [TWO_SUM, ROTATE]) {
      const outcomes = await answer(language, t.signature, t.code[language], t.cases.map(([call]) => call));
      expect(outcomes.map((o) => o.verdict), outcomes[0].message).toEqual(t.cases.map(() => "OK"));
      t.cases.forEach(([call, expected], i) => expect(outputMatches(outcomes[i].output, expected, { style: "function" }), `${call}: ${outcomes[i].output}`).toBe(true));
    }
    // JavaScript's numbers cannot hold every long.
    const values = VALUES.filter(([type]) => type !== "long" || (language !== "javascript" && language !== "typescript"));
    await Promise.all(values.map(async ([type, value, names]) => {
      const signature: Signature = { name: "same", params: [{ name: "v", type }], returns: type };
      const [o] = await answer(language, signature, ECHO[language](names[language as "java"] ?? ""), [`same(${value})`]);
      expect(o.verdict, `${type}: ${o.message}`).toBe("OK");
      expect(outputMatches(o.output, value, { style: "function" }), `${type}: ${o.output} is not ${value}`).toBe(true);
      expect(`${o.logs}${o.message}`).toContain("seen");
    }));
  }, 300_000);

  it.each(functionLanguages(true))("%s: the starter code compiles as soon as it returns something", async (language) => {
    const signature: Signature = { name: "walk", params: [{ name: "root", type: "TreeNode" }, { name: "lists", type: "ListNode[]" }, { name: "word", type: "string" }], returns: "ListNode" };
    const starter = signatureStarter(language, signature)!;
    const body: Record<string, string> = { python: "return lists[0]", java: "return lists[0];", cpp: "return lists[0];", go: "return lists[0]", javascript: "return lists[0];", typescript: "return lists[0];" };
    const code = language === "python" ? starter.replace("pass", body.python) : starter.replace("{\n\n", `{\n${body[language]}\n`);
    const [o] = await answer(language, signature, code, ['walk([1, null, 2], [[7, 8]], "x")']);
    expect(o, o.message).toMatchObject({ verdict: "OK", output: "[7,8]" });
  }, 60_000);

  it.each([
    ["java", "class Solution {\n  public int[] twoSum(int[] nums, int target) {\n    return nums[99] > 0 ? nums : null;\n  }\n}", "RE", /ArrayIndexOutOfBounds[\s\S]*Main\.java:3\)$/],
    ["java", "class Solution { public int[] twoSum(int[] nums, int target) { return x; } }", "CE", /^Main\.java:1: error: cannot find symbol\nclass Solution \{.*\n {68,72}\^/],
    ["cpp", "class Solution {\npublic:\n  vector<int> twoSum(vector<int>& nums, int target) {\n    return x;\n  }\n};", "CE", /main\.cpp:4:12: error: .*x.* was not declared/],
    ["go", "func twoSum(nums []int, target int) []int {\n\treturn x\n}", "CE", /main\.go:2:9: undefined: x/],
    ["go", "func twoSum(nums []int, target int) []int {\n\treturn nums[target:]\n}", "RE", /^panic: runtime error: slice bounds out of range[\s\S]*main\.go:2/],
    ["python", "def twoSum(nums, target):\n    return nums[99]", "RE", /^Traceback \(most recent call last\):\n {2}File "main\.py", line 2, in twoSum\n[\s\S]*IndexError: list index out of range$/],
    ["python", "def twoSum(nums, target):\n    return nums[", "CE", /File "main\.py", line 2/],
    ["python", "def other():\n    pass", "RE", /没有找到函数 twoSum/],
  ])("%s: tells what went wrong at the learner's own lines (%#)", async (language, code, verdict, message) => {
    const [o] = await answer(language, TWO_SUM.signature, code, ["twoSum([2, 7, 11, 15], 9)"]);
    expect(o.verdict).toBe(verdict);
    expect(o.message).toMatch(message);
    expect(o.message).not.toMatch(/__zl|judge\.go|import java\.util/);
  }, 60_000);
});

describe("SQL questions for MySQL", () => {
  const run = (code: string, setups: string[], cpuSeconds = 2) => execute({ questionId: "q", language: "mysql", code }, { ...limits, cpuSeconds, wallSeconds: 5, languages: { mysql: 1 }, cases: setups.map((stdin) => ({ stdin, expected: "" })) });
  const setup = "CREATE TABLE emp (id INT PRIMARY KEY, name VARCHAR(20), pay DECIMAL(8,2), born DATE);\nINSERT INTO emp VALUES (1, '小明', 10.50, '2001-02-03'), (2, 'Bob', NULL, NULL);";

  it("answers from MySQL itself, each case in a database of its own", async () => {
    const outcomes = await run("SELECT name, pay, born, CONCAT_WS('-', id, name), JSON_EXTRACT('{\"a\": 1}', '$.a'), x'0aff' FROM emp ORDER BY id; ", [setup, setup.replace("小明", "小红"), "CREATE TABLE emp (id INT, name TEXT, pay INT, born DATE)"]);
    expect(outcomes.map((o) => o.stdout)).toEqual(["小明\t10.50\t2001-02-03\t1-小明\t1\t0aff\nBob\tNULL\tNULL\t2-Bob\t1\t0aff\n", "小红\t10.50\t2001-02-03\t1-小红\t1\t0aff\nBob\tNULL\tNULL\t2-Bob\t1\t0aff\n", ""]);
    const [version] = await run("SELECT @@version", [""]);
    expect(version.stdout).toMatch(/^8\./);
  }, 60_000);

  it("keeps nothing of one case for the next, and nothing outside its database is reachable", async () => {
    const outcomes = await run("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE(); CREATE TABLE left_behind (a INT); SET @@session.sql_mode = ''; SELECT @@sql_mode LIKE '%ONLY_FULL%', (SELECT COUNT(*) FROM information_schema.tables WHERE table_name = 'left_behind')", ["", "", "SELECT 1"]);
    expect(outcomes.map((o) => o.stdout)).toEqual(["0\t1\n", "0\t1\n", "0\t1\n"]);
    for (const query of ["SELECT * FROM mysql.user", "SHUTDOWN", "CREATE DATABASE other", "SELECT 1 INTO OUTFILE '/work/x'", "SET GLOBAL max_connections = 1"]) {
      const [o] = await run(query, [""]);
      expect(o.verdict, query).toBe("RE");
      expect(o.message).toMatch(/denied|--secure-file-priv/);
    }
    const [grouped] = await run("SELECT name, COUNT(*) FROM emp GROUP BY pay", [setup]);
    expect(grouped).toMatchObject({ verdict: "RE", message: expect.stringContaining("only_full_group_by") });
  }, 120_000);

  it("says what is wrong, and stops what takes too long or prints too much", async () => {
    expect((await run("SELEC 1", [""]))[0]).toMatchObject({ verdict: "CE", message: expect.stringContaining("ERROR 1064") });
    expect((await run("SELECT 1", ["CREATE TABL x"]))[0]).toMatchObject({ verdict: "RE", message: expect.stringMatching(/^建表数据出错：ERROR 1064/) });
    const many = `CREATE TABLE n (i INT); INSERT INTO n VALUES ${Array.from({ length: 500 }, (_, i) => `(${i})`).join(",")};`;
    const slow = await run("SELECT SUM(SQRT(a.i * b.i + c.i)) FROM n a, n b, n c", [many, many], 0.5);
    expect(slow.map((o) => o.verdict)).toEqual(["TLE", "TLE"]);
    expect((await run("SELECT a.i, b.i, c.i FROM n a, n b, n c", [many]))[0].verdict).toBe("OLE");
  }, 120_000);

  it("runs hundreds of cases on one server", async () => {
    const started = Date.now();
    const outcomes = await run("SELECT SUM(id) FROM emp", Array.from({ length: 300 }, (_, i) => `CREATE TABLE emp (id INT); INSERT INTO emp VALUES (${i}), (1);`));
    expect(outcomes.map((o) => o.stdout)).toEqual(outcomes.map((_, i) => `${i + 1}\n`));
    expect(Date.now() - started).toBeLessThan(60_000);
  }, 90_000);
});
