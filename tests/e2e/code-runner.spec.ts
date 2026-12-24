import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { withAdmin } from "../../src/lib/db/core";
import { createAccount, go, login, noHorizontalOverflow, ready, selectValue } from "./fixtures";

/**
 * The browser's code runners against the real thing: every program below runs in Node.js or
 * CPython on this machine and in the runner, as the site serves it, and must print the same and
 * end the same way.
 */
type Program = [name: string, code: string, stdin?: string];
type Reply = { stdout?: string; stderr?: string; error?: { kind: string; message: string } | null; loaded?: boolean };

const JS: Program[] = [
  ["reads a Buffer", `const s=require("fs").readFileSync(0).toString().trim().split(/\\s+/).map(Number);console.log(s[0]+s[1])`, "1 2\n"],
  ["reads a string with an encoding object", `console.log(require("fs").readFileSync(0,{encoding:"utf-8"}).split("\\n").length)`, "a\nb\n"],
  ["readline events", `const rl=require("readline").createInterface({input:process.stdin});let n=0;rl.on("line",l=>n+=+l).on("close",()=>console.log(n))`, "1\n2\n3\n"],
  ["readline once, then more lines", `const rl=require("readline").createInterface({input:process.stdin});rl.once("line",l=>{console.log("first",l);rl.on("line",x=>console.log("more",x))})`, "1\n2\n3\n"],
  ["readline async iterator", `const rl=require("readline").createInterface({input:process.stdin});(async()=>{let n=0;for await(const l of rl)n+=+l;console.log(n)})()`, "1\n2\n3"],
  ["stdin chunks are Buffers", `const c=[];process.stdin.on("data",d=>c.push(d));process.stdin.on("end",()=>console.log(Buffer.concat(c).toString().trim().length))`, "hello\n"],
  ["output from timers", `setTimeout(()=>console.log("late"),60);let i=0;const t=setInterval(()=>{console.log(i);if(++i===3)clearInterval(t)},10);console.log("now")`],
  ["event loop order", `setTimeout(()=>{console.log("timer");Promise.resolve().then(()=>console.log("micro in timer"));process.nextTick(()=>console.log("tick in timer"));setImmediate(()=>console.log("immediate"))},0);Promise.resolve().then(()=>console.log("micro"));process.nextTick(()=>console.log("tick"));console.log("sync")`],
  ["an async function that throws", `async function main(){console.log("a");await null;throw new Error("boom")}main()`],
  ["a rejection nobody handles", `Promise.reject(new TypeError("bad"));setTimeout(()=>console.log("never"),0)`],
  ["a timer that throws", `setTimeout(()=>{throw new Error("later")},5);console.log("a")`],
  ["a syntax error at run time is no compile error", `console.log("before");JSON.parse("{")`],
  ["process.exit in a timer", `setTimeout(()=>{console.log("x");process.exit(0)},5);setInterval(()=>{},5)`],
  ["process.exitCode", `process.exitCode=3;console.log(1)`],
  ["sloppy mode", `x=5;console.log(x);function f(a){arguments[0]=9;return [a,this===globalThis]}console.log(f(1));console.log(this===module.exports,require.main===module)`],
  ["console.log of values", `class P{constructor(){this.x=1}}console.log(-0,"s",null,[1,,3],[-0],{a:{b:{c:{d:1}}}},new P(),P,()=>1,function f(){},new Map([["a",{b:1}]]),new Set([1,"2"]),new Date(0),/a/g,Symbol("q"),10n,"it's",["it's"],Object.create(null))`],
  ["console.log of long values", `console.log(Array.from({length:120},(_,i)=>i*7));console.log({name:"x".repeat(30),list:["a".repeat(20),"b".repeat(20)],n:1});const a={n:1};a.self=a;console.log(a)`],
  ["console.log formats", `console.log("%d%% %s %i %j",5,"x",3.7,{a:1},"rest");console.log("%s %O",{a:{b:1}},[1]);console.log("100%")`],
  ["console.table, group and dir", `console.table([{a:1,b:"二"},{a:2}]);console.group("g");console.log({a:1});console.groupEnd();console.dir([1])`],
  ["promises print their state", `const p=new Promise(()=>{});console.log(p,Promise.resolve(4),(async()=>"v")());const q=Promise.reject(3);q.catch(()=>{});console.log(q)`],
  ["throws a string", `console.log(1);throw "oops"`],
];

const PY: Program[] = [
  ["reads bytes", `import sys\nd=sys.stdin.buffer.read().split()\nprint(sum(map(int,d)))`, "1 2 3\n"],
  ["input() over the byte stream", `import sys\ninput=sys.stdin.buffer.readline\nn=int(input())\nprint(n, input().strip().decode())`, "3\nabc\n"],
  ["open(0)", `for line in open(0):\n    print(line.strip()[::-1])`, "abc\nde\n"],
  ["os.read", `import os\nprint(os.read(0, 10))`, "4 5\n"],
  ["writes bytes", `import sys\nsys.stdout.buffer.write(b"hi\\n")\nsys.stdout.flush()\nprint("x", end="")`],
  ["end of input", `while True:\n    try:\n        print(input())\n    except EOFError:\n        break`, "a\nb"],
  ["deep recursion", `import sys\nsys.setrecursionlimit(10**6)\ndef f(n):\n    return 0 if n==0 else 1+f(n-1)\nprint(f(20000))`],
  ["the recursion limit", `def f(n):\n    return 0 if n==0 else 1+f(n-1)\nprint(f(900))\nprint(f(5000))`],
  ["a thread with a larger stack", `import sys,threading\nthreading.stack_size(1<<26)\ndef main():\n    print(int(input())+1)\nt=threading.Thread(target=main)\nt.start()\nt.join()`, "4\n"],
  ["asyncio", `import asyncio\nasync def f(i):\n    await asyncio.sleep(0.01*i)\n    return i\nasync def main():\n    print(await asyncio.gather(*[f(i) for i in range(3)]))\nasyncio.run(main())`],
  ["os._exit ends only the program", `import os\nprint(1,flush=True)\nos._exit(0)`],
  ["runs after os._exit, with clean builtins", `import builtins\nprint(hasattr(builtins,"zz"))\nbuiltins.zz=1`],
  ["the same program again", `import builtins\nprint(hasattr(builtins,"zz"))\nbuiltins.zz=1`],
  ["an error after output", `print("p")\ndef f(x):\n    return 1/x\nf(0)`],
  ["pickle of a class in the program", `import pickle\nclass A: pass\nprint(type(pickle.loads(pickle.dumps(A()))).__name__)`],
  ["exits with a message", `import sys\nprint(1)\nsys.exit("bad")`],
];

const dir = mkdtempSync(join(tmpdir(), "zl-runner-"));
/** What Node.js or CPython prints, and whether it ends well. */
function native(kind: "js" | "py", code: string, stdin: string) {
  const file = join(dir, kind === "js" ? "main.js" : "main.py");
  writeFileSync(file, code);
  const r = spawnSync(kind === "js" ? "node" : "python3", [file], { input: stdin, encoding: "utf8", timeout: 10_000, env: { PATH: process.env.PATH } as unknown as NodeJS.ProcessEnv });
  return { stdout: r.stdout, ok: r.status === 0 };
}

/** Runs programs one after another in the site's runner: a new worker per JavaScript program, one for all Python ones. */
function inRunner(page: Page, kind: "js" | "py", programs: { code: string; stdin: string }[]): Promise<Reply[]> {
  return page.evaluate(
    async ({ kind, programs, base }) => {
      const start = () => new Worker(`/runners/${kind}-runner.js`, kind === "py" ? { type: "module" } : undefined);
      const call = (worker: Worker, message: object) =>
        new Promise<Reply>((resolve, reject) => {
          worker.onmessage = (e) => resolve(e.data as Reply);
          worker.onerror = () => reject(new Error("the runner did not load"));
          worker.postMessage({ id: 1, base, ...message });
        });
      let worker = start();
      if (kind === "py") await call(worker, { type: "load" });
      const out: Reply[] = [];
      for (const { code, stdin } of programs) {
        out.push(await call(worker, { type: "run", code, stdin, lines: code.split("\n").length }));
        if (kind === "js") {
          worker.terminate();
          worker = start();
        }
      }
      worker.terminate();
      return out;
    },
    { kind, programs, base: `/runtimes/pyodide/${process.env.npm_package_dependencies_pyodide ?? pyodideVersion()}/` },
  );
}
const pyodideVersion = () => JSON.parse(execFileSync("node", ["-p", "JSON.stringify(require('pyodide/package.json').version)"], { encoding: "utf8" })) as string;

for (const [kind, programs] of [["js", JS], ["py", PY]] as const) {
  test(`${kind === "js" ? "JavaScript" : "Python"} runs in the browser as in ${kind === "js" ? "Node.js" : "CPython"}`, async ({ page }) => {
    await page.goto("/login");
    const replies = await inRunner(page, kind, programs.map(([, code, stdin = ""]) => ({ code, stdin })));
    programs.forEach(([name, code, stdin = ""], i) => {
      const real = native(kind, code, stdin);
      expect.soft({ name, stdout: replies[i].stdout, ok: !replies[i].error }).toEqual({ name, ...real });
      if (replies[i].error) expect.soft(replies[i].error!.kind, name).toBe("RE");
    });
  });
}

test("code in the runners cannot reach the site or its storage", async ({ page }) => {
  await page.goto("/login");
  // A request the policy refuses gets no answer.
  const answered: string[] = [];
  page.on("response", (r) => void (r.url().endsWith("/api/probe") && answered.push(r.url())));
  const probe = `let o=globalThis,found=[];while(o){for(const n of ["fetch","XMLHttpRequest","WebSocket","Worker","importScripts","indexedDB","caches"]){const d=Object.getOwnPropertyDescriptor(o,n);if(d&&(d.value||d.get))found.push(n)}o=Object.getPrototypeOf(o)}console.log("found:"+found.join())`;
  const [names, imported] = await inRunner(page, "js", [
    { code: probe, stdin: "" },
    // The timer keeps the program going until the browser has answered; nothing else would.
    { code: `const wait=setInterval(()=>{},20);eval('import("'+location.origin+'/api/probe")').then(()=>console.log("loaded"),()=>console.log("blocked")).then(()=>clearInterval(wait))`, stdin: "" },
  ]);
  expect(names.stdout).toBe("found:\n");
  expect(imported.stdout).toBe("blocked\n");
  const [py] = await inRunner(page, "py", [{ code: `import js\nprint([n for n in ("fetch", "XMLHttpRequest", "Worker", "indexedDB") if getattr(js, n, None)])`, stdin: "" }]);
  expect(py.stdout).toBe("[]\n");
  expect(answered).toEqual([]);
});

async function question(email: string, answerKey: object, judgeCases: object[]) {
  const [{ id: owner }] = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users WHERE email=${email}`);
  const [q] = await withAdmin(
    (tx) => tx<{ id: string }[]>`INSERT INTO questions(owner_id,type,title,answer_key,judge_cases,prompt,answer_md)
      VALUES(${owner},'coding','求和',${tx.json({ language: "javascript", starter: "", mode: "oi", timeLimitMs: 500, ...answerKey })},${tx.json(judgeCases)},'读取两个整数，输出它们的和。','略') RETURNING id`,
    owner,
  );
  return q.id;
}

test("coding practice: a program that fails later says why, a run can be stopped, and what it logs is shown", async ({ page }) => {
  const email = await createAccount("coding-run");
  const cases = [3, 4, 5, 6, 7, 8].map((n) => ({ stdin: `${n} 1\n`, expected: `${n + 1}\n` }));
  const id = await question(email, { samples: [{ stdin: "1 2\n", expected: "3\n" }, { stdin: "2 2\n", expected: "4\n" }] }, cases);
  await login(page, email);
  await go(page, `/questions/${id}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  const editor = page.locator(".cm-content");
  const samples = page.getByRole("region", { name: "样例运行结果" });

  await editor.fill("async function main() {\n  await null;\n  throw new Error('没有读到输入');\n}\nmain();");
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(samples).toContainText("运行错误");
  await expect(samples).toContainText("Error: 没有读到输入（第 3 行）");

  await editor.fill('console.error("debug", { a: 1 });\nconst [a, b] = require("fs").readFileSync(0).toString().split(" ").map(Number);\nconsole.log(a + b);');
  await page.getByRole("button", { name: "运行样例" }).click();
  await expect(samples).toContainText("通过 2 / 2");
  // A passed case opens too: its output, and what it logged.
  await samples.getByRole("button", { name: /样例 1/ }).click();
  await expect(samples).toContainText("debug { a: 1 }");

  await editor.fill("for (;;);");
  await page.getByRole("button", { name: "运行样例" }).click();
  await page.getByRole("button", { name: "停止", exact: true }).click();
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  await expect(samples).toHaveCount(0);
  await expect(page.getByRole("button", { name: "运行样例" })).toBeEnabled();

  // Three timeouts in a row: the last practice case is not run any more.
  await page.getByRole("button", { name: "提交", exact: true }).click();
  const result = page.getByRole("region", { name: "提交结果" });
  await expect(result).toContainText("超出时间限制 · 0 / 4", { timeout: 20_000 });
  await expect(result).toContainText("超过时间限制（0.5 秒，浏览器中放宽到 2 秒），已停止");

  // The language can be read on the editor's dark bar.
  const picker = page.getByLabel("编程语言");
  await selectValue(picker, "python");
  await expect(picker).toHaveText("Python");
  const [text, back] = await picker.evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.color, s.getPropertyValue("--field-bg")];
  });
  expect(text).toMatch(/255, 255, 255/);
  expect(back).toContain("#17201b");
});

test("coding practice: a question with many cases lists the failed ones first, a page at a time", async ({ page }) => {
  const email = await createAccount("coding-long");
  const cases = Array.from({ length: 198 }, (_, i) => ({ stdin: `${i} 1\n`, expected: `${i + 1}\n` }));
  const id = await question(email, { samples: [{ stdin: "1 2\n", expected: "3\n" }, { stdin: "2 2\n", expected: "4\n" }] }, cases);
  await login(page, email);
  await go(page, `/questions/${id}`);
  await ready(page);
  await page.getByRole("button", { name: "练这道题" }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  // Wrong for every multiple of four: 30 of the 120 cases practice judges (none of the samples).
  await page.locator(".cm-content").fill('const [a, b] = require("fs").readFileSync(0).toString().split(" ").map(Number);\nconsole.log(b === 1 && a % 4 === 0 ? "?" : a + b);');
  await page.getByRole("button", { name: "提交", exact: true }).click();
  const result = page.getByRole("region", { name: "提交结果" });
  await expect(result).toContainText("答案错误 · 90 / 120", { timeout: 30_000 });
  const rows = result.getByRole("listitem");
  await expect(result.getByRole("radio", { name: "未通过 30" })).toBeChecked();
  await expect(rows.filter({ hasText: "测试用例" })).toHaveCount(10);
  // The first one is open. Its number is the one the editor shows (hidden cases follow the samples).
  await expect(result.getByRole("button", { name: /测试用例 3(?!\d)/ })).toHaveAttribute("aria-expanded", "true");
  await expect(result.getByLabel("实际输出")).toContainText("?");
  await result.getByRole("button", { name: "下一页" }).click();
  await expect(rows.filter({ hasText: "测试用例 43" })).toHaveCount(1);
  await result.getByRole("radio", { name: "全部 120" }).click();
  await expect(rows.first()).toContainText("样例 1");
  await noHorizontalOverflow(page);
});

test("the editor of a custom checker is readable: light code on the dark background", async ({ page }) => {
  const email = await createAccount("coding-checker");
  const id = await question(email, { comparison: "checker", checker: { language: "python", code: "print('AC')" }, samples: [] }, [{ stdin: "1\n", expected: "1\n" }]);
  await login(page, email);
  await go(page, `/questions/${id}/edit`);
  const editor = page.locator('.cm-content[aria-label="判题程序代码"]');
  await expect(editor).toHaveText("print('AC')");
  // The first ancestor with a background of its own.
  const behind = await editor.evaluate((el) => {
    let e: Element | null = el;
    while (e && /rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(e).backgroundColor)) e = e.parentElement;
    return e && getComputedStyle(e).backgroundColor;
  });
  expect(behind).toBe("rgb(23, 32, 27)");
});
