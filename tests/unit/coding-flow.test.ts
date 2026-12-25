import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { outputMatches, practiceCaseCount, practiceCases, programOutput } from "@/lib/coding-task";
import { canonicalJson, sameValue, withFunctionHarness } from "@/lib/coding-function";
import { judgeRoute, languagesFor, starterFor } from "@/lib/coding-languages";
import { diffOutput } from "@/lib/output-diff";
import { CODING_LANGUAGES } from "@/lib/question-types";
import { questionInput } from "@/lib/validation/schemas";
import { compileScript, PGLITE_VERSION, SQLJS_VERSION } from "@/components/code/browser-runner";
import { tidyMessage } from "@/features/questions/coding-judge";

describe("practice judges the first 60 % of the cases, exams all of them", () => {
  it("rounds down but keeps at least one", () => {
    expect([0, 1, 2, 3, 4, 5, 10, 11, 50].map(practiceCaseCount)).toEqual([0, 1, 1, 1, 2, 3, 6, 6, 30]);
    const cases = ["a", "b", "c", "d", "e"].map((stdin) => ({ stdin, expected: "" }));
    expect(practiceCases(cases).map((c) => c.stdin)).toEqual(["a", "b", "c"]);
  });
});

describe("where an output differs", () => {
  it("marks the changed part of a line and names the difference", () => {
    const d = diffOutput("1 2 3\n4\n", "1 2 4\n4\n");
    expect(d.firstLine).toBe(0);
    expect(d.expected[0]).toMatchObject({ state: "changed", from: 4, to: 5 });
    expect(d.actual[0]).toMatchObject({ state: "changed", from: 4, to: 5 });
    expect(d.expected[1].state).toBe("same");
    expect(d.hint).toBe("从第 1 行开始不同");
  });
  it("explains whitespace, newlines and line counts", () => {
    expect(diffOutput("3\n", "3").hint).toBe("末尾少了一个换行");
    expect(diffOutput("3", "3\n").hint).toBe("末尾多了一个换行");
    expect(diffOutput("a\nb\n", "a \nb\n").hint).toBe("只有行尾空格不同");
    expect(diffOutput("1 2\n", "1\n2\n").hint).toBe("内容相同，只有空格或换行的位置不同");
    expect(diffOutput("1\n2\n3\n", "1\n2\n").hint).toBe("行数不同：期望 3 行，实际 2 行");
    expect(diffOutput("1\n2\n3\n", "1\n2\n").expected[2].state).toBe("missing");
    expect(diffOutput("1\n", "").hint).toBe("没有任何输出");
    expect(diffOutput("same\n", "same\n").hint).toBeNull();
  });
});

describe("function style (core code)", () => {
  it("compares returned values as JSON", () => {
    expect(canonicalJson('{"b": [1, 2], "a": "x"}')).toBe('{"a":"x","b":[1,2]}');
    expect(canonicalJson("abc")).toBeNull();
    expect(sameValue('{"a":1,"b":[1,2]}', '{"b": [1, 2], "a": 1.0}')).toBe(true);
    expect(sameValue("0.30000000000000004", "0.3")).toBe(true);
    // An answer modulo 1e9+7 that is off by one is wrong.
    expect(sameValue("1000000006", "1000000005")).toBe(false);
    expect(sameValue("1000000006.0000001", "1000000006")).toBe(true);
    expect(sameValue("[0,1]", "[1,0]")).toBe(false);
    expect(outputMatches("[0,1]", "[0, 1]", { style: "function" })).toBe(true);
  });

  const dir = mkdtempSync(join(tmpdir(), "zl-fn-"));
  const run = (language: "javascript" | "python", code: string, call: string) => {
    const file = join(dir, language === "python" ? "main.py" : "main.js");
    writeFileSync(file, withFunctionHarness(language, code, "server"));
    return execFileSync(language === "python" ? "python3" : "node", [file], { input: call, encoding: "utf8" });
  };

  it("runs a JavaScript function on a call, logs apart from the value, async calls awaited", () => {
    const code = "function twoSum(nums, target) {\n  console.log('seen', nums.length);\n  const m = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    if (m.has(target - nums[i])) return [m.get(target - nums[i]), i];\n    m.set(nums[i], i);\n  }\n}\nfunction debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }";
    const out = programOutput(run("javascript", code, "twoSum([2, 7, 11, 15], 9)"), "function");
    expect(out).toEqual({ output: "[0,1]", logs: "", returned: true });
    const timed = programOutput(run("javascript", code, "(async () => { const calls = []; const f = debounce((x) => calls.push(x), 20); f(1); f(2); await new Promise((r) => setTimeout(r, 50)); return { calls, n: calls.length }; })()"), "function");
    expect(timed.output).toBe('{"calls":[2],"n":1}');
  });

  it("runs a Python function on a call, or statements that set result", () => {
    const code = "def add(a, b):\n    print('adding')\n    return a + b\n";
    expect(programOutput(run("python", code, "add(1.5, 1.5)"), "function").output).toBe("3");
    expect(programOutput(run("python", code, "x = add(1, 2)\nresult = {'x': x, 'pair': (x, x)}"), "function").output).toBe('{"pair":[3,3],"x":3}');
    rmSync(dir, { recursive: true, force: true });
  });

  it("validates expected values as JSON when the question is saved", () => {
    const q = { type: "coding", prompt: "实现 add", answerMd: "略", answerKey: { language: "javascript", style: "function", samples: [{ stdin: "add(1, 2)", expected: "3" }] } };
    expect(questionInput.safeParse(q).success).toBe(true);
    expect(questionInput.safeParse({ ...q, answerKey: { ...q.answerKey, samples: [{ stdin: "f()", expected: "abc" }] } }).success).toBe(false);
    expect(questionInput.safeParse({ ...q, judgeCases: [{ stdin: "f()", expected: "abc" }] }).success).toBe(false);
    expect(questionInput.safeParse({ ...q, answerKey: { ...q.answerKey, language: "java" } }).success).toBe(false);
    expect(starterFor("python", { language: "javascript", starter: "", style: "function" })).toContain("def solution");
  });
});

describe("SQL style", () => {
  it("compares rows in any order unless the question asks for it", () => {
    expect(outputMatches("2\tb\n1\ta\n", "1\ta\n2\tb\n", { style: "sql" })).toBe(true);
    expect(outputMatches("2\tb\n1\ta\n", "1\ta\n2\tb\n", { style: "sql", sqlOrdered: true })).toBe(false);
    expect(outputMatches("1\ta\n", "1\ta\n2\tb\n", { style: "sql" })).toBe(false);
  });
  it("runs MySQL on the judge service, and nowhere else", () => {
    const mysql = { style: "sql", sqlDialect: "mysql" } as const;
    expect(judgeRoute("server", "sql", ["python", "mysql"], mysql)).toBe("server");
    expect(judgeRoute("server", "sql", ["python"], mysql)).toBeNull();
    expect(judgeRoute("browser", "sql", ["mysql"], mysql)).toBeNull();
    expect(judgeRoute("server", "sql", ["mysql"], { style: "sql", sqlDialect: "postgres" })).toBe("browser");
  });
  it("is otherwise judged in the browser, and only in SQL", () => {
    expect(judgeRoute("server", "sql", ["python", "sql"], { style: "sql" })).toBe("browser");
    expect(judgeRoute("server", "python", ["python"], { style: "sql" })).toBeNull();
    expect(judgeRoute("server", "sql", ["sql"], { style: "stdio" })).toBeNull();
    expect(languagesFor({ style: "sql" }, CODING_LANGUAGES)).toEqual(["sql"]);
    expect(judgeRoute("server", "java", ["java"], { style: "function" })).toBeNull();
    expect(judgeRoute("server", "python", ["java"], { style: "function" })).toBe("browser");
    expect(judgeRoute("browser", "java", [], { style: "stdio" })).toBeNull();
  });
  it("serves the installed sql.js and PGlite runtimes", () => {
    expect(PGLITE_VERSION).toBe(JSON.parse(readFileSync("node_modules/@electric-sql/pglite/package.json", "utf8")).version);
    expect(SQLJS_VERSION).toBe(JSON.parse(readFileSync("node_modules/sql.js/package.json", "utf8")).version);
  });
});

describe("the SQL sandbox (public/runners/sql-runner.js, on the real sql.js)", () => {
  type Reply = { stdout?: string; error?: { kind: string; message: string } | null; failed?: string };
  async function sandbox() {
    const require = createRequire(import.meta.url);
    const dist = join(process.cwd(), "node_modules/sql.js/dist/");
    const replies: Reply[] = [];
    const self: Record<string, unknown> = { postMessage: (m: Reply) => replies.push(m) };
    const context = vm.createContext({ self, performance, console, importScripts: () => (self.initSqlJs = require("sql.js")) });
    vm.runInContext(readFileSync("public/runners/sql-runner.js", "utf8"), context);
    let id = 0;
    return async (code: string, stdin = "CREATE TABLE users(id INTEGER, name TEXT);\nINSERT INTO users VALUES (1, 'Ann');") => {
      await (self.onmessage as (e: { data: unknown }) => Promise<void>)({ data: { id: ++id, type: "run", sqlBase: dist, code, stdin } });
      return replies.pop()!;
    };
  }

  it("refuses statements that open other database files, however they are written", async () => {
    const run = await sandbox();
    for (const sql of ["ATTACH 'x.db' AS x; SELECT 1", "/* hi */ attach\n database 'x.db' as x", "-- c\nVaCuUm INTO 'copy.db'", "SELECT 1; DETACH main", "VACUUM"]) {
      expect(await run(sql)).toMatchObject({ error: { kind: "RE", message: expect.stringMatching(/沙箱中不能使用 (ATTACH|DETACH|VACUUM)/) } });
    }
    // Words that only look like them are fine.
    expect(await run("SELECT 'attach' AS vacuum FROM users")).toMatchObject({ stdout: "attach\n", error: null });
  });

  it("gives every run a fresh database with nothing but the case's tables", async () => {
    const run = await sandbox();
    expect(await run("DROP TABLE users; CREATE TABLE kept(x); INSERT INTO kept VALUES (42); SELECT 'dropped'")).toMatchObject({ stdout: "dropped\n", error: null });
    expect(await run("SELECT name FROM users")).toMatchObject({ stdout: "Ann\n", error: null });
    expect((await run("SELECT x FROM kept")).error?.message).toMatch(/no such table: kept/);
    for (const site of ["questions", "users_sessions", "code_submissions"]) expect((await run(`SELECT * FROM ${site}`)).error?.message).toMatch(/no such table/);
    expect((await run("SELECT load_extension('x')")).error?.message).toMatch(/no such function/);
    expect((await run("SELECT readfile('/etc/passwd')")).error?.message).toMatch(/no such function/);
    // The answer's last query decides the output, even when it returns no rows.
    expect(await run("SELECT name FROM users; SELECT name FROM users WHERE id = 9")).toMatchObject({ stdout: "", error: null });
  });
});

describe("compiling an answer for the browser", () => {
  it("keeps a plain script sloppy, as Node does, and makes ES modules strict CommonJS", async () => {
    expect(await compileScript("javascript", "x = 1;\nconsole.log(x)")).toEqual({ code: "x = 1;\nconsole.log(x)", esm: false });
    const typed = await compileScript("typescript", "const a: number = 1;\nenum E { A }\nconsole.log(a, E.A)");
    expect(typed).toMatchObject({ esm: false });
    expect((typed as { code: string }).code).not.toContain("use strict");
    const compiled = await compileScript("javascript", 'import fs from "fs";\nexport const a = 1;\nconsole.log(fs, a)');
    expect(compiled).toMatchObject({ esm: true, code: expect.stringContaining("require('fs')") });
    expect((compiled as { code: string }).code).toMatch(/^"use strict";/);
    // The word alone (a comment, a string, a dynamic import) makes no module.
    expect(await compileScript("javascript", '// import a from "b"\nimport("fs").then(() => 1)')).toMatchObject({ esm: false, code: expect.not.stringContaining("use strict") });
  });
  it("says where a compile error is", async () => {
    expect(await compileScript("javascript", "let a = 1;\nlet b = ;")).toEqual({ error: expect.stringMatching(/^SyntaxError: .*（第 2 行第 \d+ 列）$/) });
  });
});

describe("what a failed function answer says", () => {
  const dir = mkdtempSync(join(tmpdir(), "zl-tidy-"));
  const failure = (language: "javascript" | "python", code: string, call: string) => {
    const file = join(dir, language === "python" ? "main.py" : "main.js");
    writeFileSync(file, withFunctionHarness(language, code, "server"));
    try {
      execFileSync(language === "python" ? "python3" : "node", [file], { input: call, encoding: "utf8", stdio: "pipe" });
    } catch (e) {
      return tidyMessage(String((e as { stderr: string }).stderr)).replaceAll(`${dir}/`, "");
    }
    throw new Error("the answer did not fail");
  };
  it("names the learner's own lines, not those of the harness or the runtime", () => {
    const js = failure("javascript", "function twoSum(nums) {\n  return nums.map.x.y;\n}", "twoSum([1])");
    expect(js).toMatch(/TypeError: Cannot read properties of undefined \(reading 'y'\)\n\s+at twoSum \(main\.js:2:\d+\)$/);
    expect(js).not.toMatch(/__zl|node:internal/);
    const py = failure("python", "def two_sum(nums):\n    return nums[9]\n", "two_sum([1])");
    expect(py).toMatch(/^Traceback[^\n]*\n {2}File "main\.py", line 2, in two_sum\n/);
    expect(py).toMatch(/IndexError: list index out of range$/);
    expect(py).not.toMatch(/__zl|<case>/);
  });
  it("keeps an ordinary traceback whole", () => {
    const text = 'Traceback (most recent call last):\n  File "/work/main.py", line 3, in <module>\n    f()\n  File "/work/main.py", line 2, in f\n    return 1 / 0\nZeroDivisionError: division by zero';
    expect(tidyMessage(text)).toBe(text.replaceAll("/work/", ""));
  });
});
