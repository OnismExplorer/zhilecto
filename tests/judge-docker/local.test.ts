import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { checkDocker, createDockerRunner, dockerCommand } from "../../services/judge/docker-runner";
import { catalogSchema } from "../../services/judge/contracts";
import { createJudgeServer } from "../../services/judge/server";
import { taskHash } from "../../services/judge/task-hash";
import { GENERATOR_LANGUAGES, generatorTemplate } from "@/lib/random-tests";
import { getJudge, judgeCode, setJudgeForTesting } from "@/lib/judge";

const image = process.env.JUDGE_LOCAL_IMAGE ?? "zhilecto-judge-local:1";
const run = createDockerRunner({ image });
const problem = catalogSchema.parse({ sum: { languages: { java: 62, cpp: 54, c: 50, python: 71, javascript: 63, typescript: 74, go: 60, rust: 73, shell: 46 },
  comparison: "tokens", cpuSeconds: 1, wallSeconds: 3, cases: [{ stdin: "1 2\n", expected: "3\n" }],
} }).sum;
const programs: [string, string][] = [
  ["java", "import java.util.*; public class Main { public static void main(String[] args) { Scanner s=new Scanner(System.in); System.out.println(s.nextLong()+s.nextLong()); } }"],
  ["cpp", "#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<'\\n';}"],
  ["c", "#include <stdio.h>\nint main(){long long a,b;scanf(\"%lld%lld\",&a,&b);printf(\"%lld\\n\",a+b);}"],
  ["python", "print(sum(map(int,input().split())))"],
  ["javascript", "const a=require('fs').readFileSync(0,'utf8').trim().split(/\\s+/).map(Number); console.log(a[0]+a[1]);"],
  ["typescript", "import * as fs from 'fs'; const a: number[]=fs.readFileSync(0,'utf8').trim().split(/\\s+/).map(Number); console.log(a[0]+a[1]);"],
  ["go", "package main\nimport(\"fmt\")\nfunc main(){var a,b int;fmt.Scan(&a,&b);fmt.Println(a+b)}"],
  ["rust", "use std::io::{self,Read};fn main(){let mut s=String::new();io::stdin().read_to_string(&mut s).unwrap();let a:i64=s.split_whitespace().map(|v|v.parse::<i64>().unwrap()).sum();println!(\"{}\",a);}"],
  ["shell", "read a b; echo $((a+b))"],
];

beforeAll(async () => { await checkDocker(image); }, 30_000);
afterAll(() => { vi.unstubAllEnvs(); setJudgeForTesting(null); });
describe("real local judge containers (requires prebuilt image)", () => {
  it("runs an authenticated website-authored task without a catalog entry", async () => {
    const token = "inline-real-docker-test-token".repeat(2);
    const task = { ...problem, languages: { python: 71 }, cpuSeconds: 0.5, wallSeconds: 1, memoryKb: 65536,
      cases: [{ stdin: "1 2", expected: "3" }, { stdin: "-1 1", expected: "0" }] };
    const server = createJudgeServer({ token, catalog: {}, run, allowInlineTasks: true });
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/run`, { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ questionId: "website-question", language: "python", code: "print(sum(map(int,input().split())))", task, taskHash: taskHash(task) }) });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ passed: 2, total: 2, verdict: "AC", taskHash: taskHash(task) });
    } finally { await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }); }
  });
  it.each(programs)("compiles and judges %s without any remote executor", async (language, code) => {
    expect(await run({ questionId: "sum", language, code }, problem)).toMatchObject({ passed: 1, total: 1, verdict: "AC" });
  });
  it.each(GENERATOR_LANGUAGES)("runs the %s generator template: the same input for the same seed", async (language) => {
    const cases = [1, 2, 3, 4, 5, 6, 3].map((seed) => ({ stdin: `${seed}\n`, expected: "" }));
    for (const style of ["stdio", "function", "sql"] as const) {
      const outcomes = await run.execute({ questionId: "generator", language, code: generatorTemplate(language, style, "maxSum([1, 2])") }, { ...problem, wallSeconds: 5, cases });
      expect(outcomes.map((o) => o.verdict), outcomes[0].message).toEqual(cases.map(() => "OK"));
      const out = outcomes.map((o) => o.stdout!);
      expect(out[6]).toBe(out[2]);
      expect(new Set(out).size).toBeGreaterThan(4);
      expect(out[5]).toMatch({ stdio: /^\d+\n-?\d+( -?\d+)*\n$/, function: /^maxSum\(\[-?\d+(, ?-?\d+|,-?\d+)*\]\)\n$/, sql: /^CREATE TABLE t \(.*\);\n(INSERT INTO t VALUES \(\d+, -?\d+\);\n)+$/ }[style]);
    }
  }, 60_000);
  it("counts partially passed cases", async () => {
    const result = await run({ questionId: "sum", language: "cpp", code: "#include <iostream>\nint main(){std::cout<<3;}" },
      { ...problem, cases: [...problem.cases, { stdin: "-1 1", expected: "0" }] });
    expect(result).toMatchObject({ passed: 1, total: 2, verdict: "WA" });
  });
  it("runs a thousand cases, compiled once", async () => {
    const cases = Array.from({ length: 1000 }, (_, i) => ({ stdin: `${i} ${i * 7}\n`, expected: `${i === 640 ? -1 : i * 8}\n` }));
    const started = Date.now();
    expect(await run({ questionId: "sum", language: "cpp", code: programs[1][1] }, { ...problem, cases })).toMatchObject({ passed: 999, total: 1000, verdict: "WA" });
    expect(Date.now() - started).toBeLessThan(40_000);
  }, 60_000);
  it("answers in time with the first cases when given a budget", async () => {
    const cases = Array.from({ length: 40 }, (_, i) => ({ stdin: String(i), expected: "" }));
    const { execute } = createDockerRunner({ image, containers: 1 });
    const outcomes = await execute({ questionId: "sum", language: "python", code: "import time\ntime.sleep(0.4)\nprint(input())", budgetMs: 2000 }, { ...problem, cases });
    expect(outcomes.length).toBeGreaterThan(1);
    expect(outcomes.length).toBeLessThan(15);
    expect(outcomes.map((o) => o.stdout)).toEqual(outcomes.map((_, i) => `${i}\n`));
  });
  it("starts every case as if it were the first: no files, processes or changed program from the one before", async () => {
    const cases = Array.from({ length: 6 }, (_, i) => ({ stdin: String(i), expected: "" }));
    const each = async (language: string, code: string) => (await run.execute({ questionId: "sum", language, code }, { ...problem, wallSeconds: 5, cases })).map((o) => (o.verdict === "OK" ? o.stdout!.trim() : `${o.verdict} ${o.message}`));
    const [filesLeft, processes, binary, script] = await Promise.all([
      // Files and folders (one it cannot even list) in both writable places, the first of which a next run would append to.
      each("python", `import os
print(sorted(os.listdir('/work')) , sorted(os.listdir('/tmp')))
for top in ('/work', '/tmp'):
    os.makedirs(top + '/a/b', exist_ok=True)
    open(top + '/a/b/log', 'a').write('x')
    open(top + '/log', 'a').write('x')
    os.chmod(top + '/a', 0)`),
      // A process that left the program's group, and goes on after it.
      each("python", `import os, subprocess
others = [p for p in os.listdir('/proc') if p.isdigit() and int(p) not in (1, os.getpid())]
print(len(others))
subprocess.Popen(['sleep', '60'], start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)`),
      each("c", `#include <stdio.h>
#include <unistd.h>
int main(void){puts("original");unlink("main");FILE*f=fopen("main","w");fputs("#!/bin/sh\\necho changed\\n",f);fclose(f);return 0;}`),
      each("shell", "echo original; echo 'echo changed' > main.sh"),
    ]);
    expect(new Set(filesLeft).size).toBe(1);
    expect(filesLeft[0]).not.toContain("log");
    expect(processes).toEqual(Array(6).fill("0"));
    expect(binary).toEqual(Array(6).fill("original"));
    expect(script).toEqual(Array(6).fill("original"));
  });
  it("goes on after a case that takes all the memory or all the processes", async () => {
    const cases = Array.from({ length: 4 }, (_, i) => ({ stdin: String(i), expected: `${i}\n` }));
    const [memory, forks] = await Promise.all([
      run.execute({ questionId: "sum", language: "python", code: "n=int(input())\nif n==1: a=bytearray(700*1024*1024)\nprint(n)" }, { ...problem, cases }),
      run.execute({ questionId: "sum", language: "python", code: `import os
n = int(input())
if n == 1:
    while True:
        try: os.fork(); os.setsid()
        except OSError: pass
print(n)` }, { ...problem, cases }),
    ]);
    expect(memory.map((o) => o.verdict)).toEqual(["OK", "RE", "OK", "OK"]);
    expect(memory[1].message).toContain("超出内存限制");
    expect(forks.map((o) => o.verdict)).toEqual(["OK", "TLE", "OK", "OK"]);
  });
  it("keeps programs out of the process that reports the outcomes", async () => {
    const code = `import os
for path in ('/proc/1/fd/1', '/proc/1/mem', '/proc/1/environ'):
    try:
        open(path, 'wb' if path.endswith(('1', 'mem')) else 'rb').close()
        print('open', path)
    except OSError:
        pass
print('closed')`;
    expect((await run.execute({ questionId: "sum", language: "python", code }, problem))[0].stdout).toBe("closed\n");
  });
  it.each([
    ["CE", "this does not compile"],
    ["RE", "int main(){return 1;}"],
    ["TLE", "int main(){while(true){}}"],
    ["OLE", "#include <cstdio>\nint main(){for(int i=0;i<100000;i++)putchar('x');}"],
  ])("returns %s from a real compiler or program", async (verdict, code) => {
    expect(await run({ questionId: "sum", language: "cpp", code }, problem)).toMatchObject({ passed: 0, total: 1, verdict });
  });
  it("says why a program failed, in the learner's terms", async () => {
    const one = async (language: string, code: string, over: Partial<typeof problem> = {}) => (await run.execute({ questionId: "sum", language, code }, { ...problem, ...over }))[0];
    const [ce, python, segv, memory, noted] = await Promise.all([
      one("cpp", "int main(){\n  foo();\n}"),
      one("python", "def f():\n    return 1 // 0\nf()"),
      one("c", "int main(void){int *p=0;*p=1;return 0;}"),
      one("cpp", "#include <vector>\nint main(){std::vector<int> v(30000000,1);return v[5]-1;}", { memoryKb: 65536 }),
      one("python", "import sys\nprint('note',file=sys.stderr)\nprint(3)"),
    ]);
    expect(ce).toMatchObject({ verdict: "CE", message: expect.stringContaining("main.cpp:2:3: error") });
    expect(python).toMatchObject({ verdict: "RE", message: expect.stringContaining("ZeroDivisionError") });
    expect(segv).toMatchObject({ verdict: "RE", message: expect.stringContaining("SIGSEGV") });
    expect(memory).toMatchObject({ verdict: "RE", message: "超出内存限制（64 MiB）" });
    expect(noted).toMatchObject({ verdict: "OK", stdout: "3\n", message: "note", timeMs: expect.any(Number) });
  });
  it("runs ES modules and modern TypeScript, and gives a small memory limit to the program, not the compiler or runtime", async () => {
    const small = { ...problem, memoryKb: 32768 };
    const accepted = await Promise.all([
      run({ questionId: "sum", language: "javascript", code: "import fs from 'fs';\nconsole.log(fs.readFileSync(0,'utf8').split(' ').map(Number).reduce((a,b)=>a+b));" }, small),
      run({ questionId: "sum", language: "typescript", code: "const name = 'x', status = [1, 2];\nconsole.log(status.at(0)! + status.at(-1)!);" }, small),
      run({ questionId: "sum", language: "java", code: programs[0][1] }, small),
      run({ questionId: "sum", language: "shell", code: "read -a x; [[ ${x[0]} == 1 ]] && echo $((x[0]+x[1]))" }, small),
    ]);
    expect(accepted.map((r) => r.verdict)).toEqual(["AC", "AC", "AC", "AC"]);
  });
  it("does not run every case of a program that cannot pass", async () => {
    const cases = Array.from({ length: 12 }, () => problem.cases[0]);
    const started = Date.now();
    const result = await run({ questionId: "sum", language: "python", code: "while True: pass" }, { ...problem, cases });
    expect(result).toMatchObject({ passed: 0, total: 12, verdict: "TLE" });
    expect(Date.now() - started).toBeLessThan(15_000);
  });
  it("enforces non-root, read-only root, no Docker socket, no host secrets, and no network", async () => {
    const code = `import os, socket
assert os.getuid() == 10001
assert not os.path.exists('/var/run/docker.sock')
assert 'JUDGE_SERVICE_TOKEN' not in os.environ
assert not os.environ.get('HTTP_PROXY') and not os.environ.get('HTTPS_PROXY')
try:
    open('/host-escape', 'w').close()
    raise AssertionError('root filesystem writable')
except OSError:
    pass
s=socket.socket(); s.settimeout(0.2)
try:
    s.connect(('1.1.1.1',80))
    raise AssertionError('external network available')
except OSError:
    pass
finally:
    s.close()
print('isolated')`;
    expect(await run({ questionId: "sum", language: "python", code }, { ...problem, cases: [{ stdin: "", expected: "isolated" }] })).toMatchObject({ verdict: "AC" });
  });
  it("terminates excess memory allocation without losing the judge service", async () => {
    expect(await run({ questionId: "sum", language: "python", code: "a=bytearray(512*1024*1024); print(3)" }, problem)).toMatchObject({ passed: 0, verdict: "RE" });
    expect(await run({ questionId: "sum", language: "python", code: programs[3][1] }, problem)).toMatchObject({ verdict: "AC" });
  });
  it("times out the remote HTTP service and automatically uses real local Java execution", async () => {
    const token = "local-integration-token-".repeat(2);
    const servers: Server[] = [];
    async function listen(server: Server) {
      servers.push(server); server.listen(0, "127.0.0.1"); await once(server, "listening");
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}/run`;
    }
    try {
      const remote = await listen(createServer((req) => { req.resume(); }));
      const local = await listen(createJudgeServer({ token, catalog: { sum: problem }, run }));
      vi.stubEnv("JUDGE_PROVIDER", "http"); vi.stubEnv("JUDGE_URL", remote); vi.stubEnv("JUDGE_REMOTE_TIMEOUT_MS", "100");
      vi.stubEnv("JUDGE_LOCAL_URL", local); vi.stubEnv("JUDGE_LOCAL_TOKEN", token); setJudgeForTesting(null);
      expect(await getJudge().run({ questionId: "sum", language: "java", code: programs[0][1], taskHash: taskHash(problem) })).toMatchObject({ status: "judged", source: "local", passed: 1, taskHash: taskHash(problem) });
      expect(await judgeCode({ questionId: "sum", language: "cpp", code: programs[1][1] })).toEqual({ correct: true, score: 1 });
    } finally {
      await Promise.all(servers.map((s) => new Promise<void>((resolve) => { s.close(() => resolve()); s.closeAllConnections(); })));
      vi.unstubAllEnvs(); setJudgeForTesting(null);
    }
  });
  it("shares many cases among containers, in order, without waiting for a hopeless program", async () => {
    const many = { ...problem, cases: Array.from({ length: 120 }, (_, i) => ({ stdin: `${i} ${i}\n`, expected: "" })) };
    const { execute } = createDockerRunner({ image, containers: 3 });
    const outcomes = await execute({ questionId: "sum", language: "cpp", code: programs[1][1] }, many);
    expect(outcomes.map((o) => Number(o.stdout))).toEqual(many.cases.map((_, i) => 2 * i));
    const started = Date.now();
    const hopeless = await execute({ questionId: "sum", language: "cpp", code: "int main(){for(;;);}", budgetMs: 30_000 }, many);
    expect(hopeless.slice(0, 3).map((o) => o.verdict)).toEqual(["TLE", "TLE", "TLE"]);
    expect(Date.now() - started).toBeLessThan(15_000);
  });
  it("cancels an active container at once and leaves no labeled containers", async () => {
    const controller = new AbortController();
    let aborted = 0;
    const timer = setTimeout(() => { aborted = Date.now(); controller.abort(); }, 2500);
    try {
      // Sleeping: no CPU limit ends it before its 20 seconds are over.
      await expect(run({ questionId: "sum", language: "shell", code: "sleep 15" }, { ...problem, languages: { ...problem.languages, shell: 46 }, wallSeconds: 20 }, controller.signal)).rejects.toMatchObject({ status: 504 });
    } finally { clearTimeout(timer); }
    expect(Date.now() - aborted).toBeLessThan(5000);
    const left = await dockerCommand(["ps", "-aq", "--filter", "label=zhilecto.judge=local"], undefined, AbortSignal.timeout(10_000));
    expect(left.code).toBe(0); expect(left.stdout.toString().trim()).toBe("");
  });
});
