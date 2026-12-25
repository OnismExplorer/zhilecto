import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogSchema, compareOutput, JudgeFailure, restOfCases } from "../../services/judge/contracts";
import { createRunner } from "../../services/judge/runner";
import { createJudgeServer } from "../../services/judge/server";
import { taskHash } from "../../services/judge/task-hash";
import { getJudge, setJudgeForTesting } from "@/lib/judge";

const catalog = catalogSchema.parse({ sum: { languages: { python: 71 }, cases: [
  { stdin: "1 2", expected: "3\n" }, { stdin: "-1 1", expected: "0\n" },
] } });
const submission = { questionId: "sum", language: "python", code: "print(sum(map(int,input().split())))" };
const auth = "a".repeat(32);
const servers: Server[] = [];
async function listen(server: Server) {
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
afterEach(async () => {
  vi.unstubAllEnvs(); setJudgeForTesting(null);
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((e) => e ? reject(e) : resolve()); server.closeAllConnections();
  })));
});
const encoded = (s: string) => Buffer.from(s).toString("base64");
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
function backend(statuses = [3, 3], outputs = ["3\n", "0\n"]) {
  return vi.fn<typeof fetch>().mockResolvedValueOnce(json([{ token: "one" }, { token: "two" }]))
    .mockResolvedValueOnce(json({ submissions: [
      { token: "two", status_id: statuses[1], stdout: encoded(outputs[1]) },
      { token: "one", status_id: statuses[0], stdout: encoded(outputs[0]) },
    ] }));
}

describe("black box judge", () => {
  it("accepts bounded inline tasks only when enabled and authenticated, and binds their hash", async () => {
    const run = vi.fn().mockResolvedValue({ passed: 2, total: 2, verdict: "AC", message: "ok" });
    const disabled = await listen(createJudgeServer({ token: auth, catalog: {}, run }));
    const enabled = await listen(createJudgeServer({ token: auth, catalog: {}, run, allowInlineTasks: true }));
    const body = JSON.stringify({ ...submission, task: catalog.sum, taskHash: taskHash(catalog.sum) });
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${auth}` };
    expect((await fetch(`${disabled}/run`, { method: "POST", headers, body })).status).toBe(403);
    expect((await fetch(`${enabled}/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body })).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
    const result = await fetch(`${enabled}/run`, { method: "POST", headers, body });
    expect(await result.json()).toMatchObject({ passed: 2, taskHash: taskHash(catalog.sum) });
    expect(run.mock.calls[0][1]).toEqual(catalog.sum);
    expect((await fetch(`${enabled}/run`, { method: "POST", headers, body: JSON.stringify({ ...submission, task: { ...catalog.sum, cpuSeconds: 1000 } }) })).status).toBe(400);
  });
  it("hands on what the compiler or the program said, the time, and nothing it must not", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json([{ token: "one" }, { token: "two" }])).mockResolvedValueOnce(json({ submissions: [
      { token: "one", status_id: 6, stdout: null, compile_output: encoded(`main.cpp:1: error\n${"x".repeat(5000)}`), time: null },
      { token: "two", status_id: 11, stdout: null, stderr: encoded("Traceback\u0007\nValueError"), message: encoded("Exited with error status 1"), time: "0.021" },
    ] }));
    await expect(createRunner({ url: "http://judge0/", fetch: fetcher }).execute({ ...submission, language: "mysql" }, { ...catalog.sum, languages: { mysql: 1 } })).rejects.toMatchObject({ status: 422, message: expect.stringContaining("Judge0") });
    const [ce, re] = await createRunner({ url: "http://judge0/", fetch: fetcher }).execute(submission, catalog.sum);
    // A compiler's first errors are kept, a program's last words.
    expect(ce.message).toMatch(/^main\.cpp:1: error\n/);
    expect(ce.message!.length).toBeLessThan(4100);
    expect(re).toEqual({ verdict: "RE", message: "Traceback\nValueError\nExited with error status 1", timeMs: 21 });
  });
  it("stops running cases one by one when the rest cannot differ", () => {
    const tle = { verdict: "TLE" as const };
    expect(restOfCases([{ verdict: "CE", message: "m" }])).toEqual({ verdict: "CE", message: "m" });
    expect(restOfCases([tle, tle])).toBeNull();
    expect(restOfCases([tle, tle, tle])).toMatchObject({ verdict: "TLE", message: expect.stringContaining("没有再运行") });
    expect(restOfCases([{ verdict: "OK" }, tle, tle])).toBeNull();
    expect(restOfCases([{ verdict: "OK" }, tle, tle, tle])).toBeNull();
  });
  it("validates private cases and configurable comparison rules", () => {
    expect(() => catalogSchema.parse({ bad: { languages: {}, cases: [] } })).toThrow();
    expect(compareOutput("3\r\n", "3\n", "exact")).toBe(true);
    expect(compareOutput(" 3", "3", "trim-end")).toBe(false);
    expect(compareOutput("3 \n", "3", "trim-end")).toBe(true);
    expect(compareOutput("3  4\n", "3\n4", "tokens")).toBe(true);
    expect(compareOutput("", " ", "tokens")).toBe(true);
    expect(compareOutput("3.0", "3", "tokens")).toBe(false);
  });

  it("judges by token, keeps expected answers private and forces resource limits", async () => {
    const fetcher = backend();
    const result = await createRunner({ url: "http://judge0/", token: "private", fetch: fetcher })(submission, catalog.sum);
    expect(result).toMatchObject({ passed: 2, total: 2, verdict: "AC" });
    const payload = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(payload.submissions[0]).toMatchObject({ source_code: encoded(submission.code), stdin: encoded("1 2"), enable_network: false, cpu_time_limit: 2, max_file_size: 64 });
    expect(payload.submissions[0]).not.toHaveProperty("expected_output");
    expect(fetcher.mock.calls[0][1]!.headers).toMatchObject({ "X-Auth-Token": "private" });
    expect(JSON.stringify(result)).not.toContain("stdin");
  });

  it.each([
    [[3, 3], ["999", "0"], "WA", 1],
    [[5, 3], ["", "0"], "TLE", 1],
    [[6, 6], ["", ""], "CE", 0],
    [[11, 3], ["", "0"], "RE", 1],
    [[3, 3], ["x".repeat(65537), "0"], "OLE", 1],
  ] as const)("maps execution outcomes %s", async (statuses, outputs, verdict, passed) => {
    const run = createRunner({ url: "http://judge0/", fetch: backend([...statuses], [...outputs]) });
    expect(await run(submission, catalog.sum)).toMatchObject({ verdict, passed, total: 2 });
  });

  it("executes without expected answers and reports what each run printed", async () => {
    const outputs = await createRunner({ url: "http://judge0/", fetch: backend([3, 5], ["3\n", ""]) }).execute(submission, catalog.sum);
    expect(outputs).toEqual([{ verdict: "OK", stdout: "3\n" }, { verdict: "TLE" }]);
    expect(await createRunner({ url: "http://judge0/", fetch: backend([3, 3], ["x".repeat(65537), "\u00ff"]) }).execute(submission, catalog.sum)).toEqual([{ verdict: "OLE" }, { verdict: "OK", stdout: "\u00ff" }]);
  });

  it("serves /execute only for authenticated website tasks", async () => {
    const run = vi.fn();
    const execute = vi.fn().mockResolvedValue([{ verdict: "OK", stdout: "3\n" }, { verdict: "CE" }]);
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${auth}` };
    const post = (url: string, value: unknown, h: Record<string, string> = headers) => fetch(`${url}/execute`, { method: "POST", headers: h, body: JSON.stringify(value) });
    const catalogOnly = await listen(createJudgeServer({ token: auth, catalog, run, execute }));
    expect((await post(catalogOnly, submission)).status).toBe(403);
    const url = await listen(createJudgeServer({ token: auth, catalog, run, execute, allowInlineTasks: true }));
    expect((await post(url, { ...submission, task: catalog.sum }, { "Content-Type": "application/json" })).status).toBe(401);
    expect((await post(url, submission)).status).toBe(400);
    expect(execute).not.toHaveBeenCalled();
    const res = await post(url, { ...submission, task: catalog.sum });
    expect(await res.json()).toEqual({ results: [{ verdict: "OK", stdout: "3\n" }, { verdict: "CE" }] });
    expect(execute.mock.calls[0][1]).toEqual(catalog.sum);
    expect(run).not.toHaveBeenCalled();
  });

  it("polls queued jobs without creating duplicate submissions", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json([{ token: "one" }, { token: "two" }]))
      .mockResolvedValueOnce(json({ submissions: [{ token: "one", status_id: 1 }, { token: "two", status_id: 2 }] }))
      .mockResolvedValueOnce(json({ submissions: [{ token: "one", status_id: 3, stdout: encoded("3") }, { token: "two", status_id: 3, stdout: encoded("0") }] }));
    expect(await createRunner({ url: "http://judge0/", fetch: fetcher, pollMs: 1 })(submission, catalog.sum)).toMatchObject({ verdict: "AC" });
    expect(fetcher.mock.calls.map((c) => c[1]!.method)).toEqual(["POST", "GET", "GET"]);
  });

  it("submits more than 20 cases in batches of at most 20", async () => {
    const cases = Array.from({ length: 45 }, (_, i) => ({ stdin: `${i} 0`, expected: `${i}\n` }));
    const problem = catalogSchema.parse({ many: { languages: { python: 71 }, cases } }).many;
    let created = 0;
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === "POST") {
        const n: number = JSON.parse(init.body as string).submissions.length;
        return json(Array.from({ length: n }, () => ({ token: `t${created++}` })));
      }
      const tokens = new URL(String(url)).searchParams.get("tokens")!.split(",");
      return json({ submissions: tokens.map((t) => ({ token: t, status_id: 3, stdout: encoded(`${t.slice(1)}\n`) })) });
    });
    expect(await createRunner({ url: "http://judge0/", fetch: fetcher })({ ...submission, questionId: "many" }, problem)).toMatchObject({ verdict: "AC", passed: 45, total: 45 });
    const posts = fetcher.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(c[1]!.body as string).submissions.length);
    expect(posts).toEqual([20, 20, 5]);
    expect(fetcher.mock.calls.filter((c) => c[1]?.method === "GET")).toHaveLength(3);
  });

  it.each([
    { submissions: [{ token: "one", status_id: 3 }] },
    { submissions: [{ token: "one", status_id: 3 }, { token: "one", status_id: 3 }] },
    { submissions: [{ token: "one", status_id: 13 }, { token: "two", status_id: 3 }] },
    { submissions: [{ token: "one", status_id: 3, stdout: "!bad!" }, { token: "two", status_id: 3 }] },
  ])("rejects partial, duplicated, corrupt or internal-error results", async (body) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json([{ token: "one" }, { token: "two" }])).mockResolvedValueOnce(json(body));
    await expect(createRunner({ url: "http://judge0/", fetch: fetcher })(submission, catalog.sum)).rejects.toMatchObject({ status: 502 });
  });

  it("times out polling and rejects unsupported languages before submission", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json([{ token: "one" }, { token: "two" }]))
      .mockImplementation(async () => json({ submissions: [{ token: "one", status_id: 1 }, { token: "two", status_id: 2 }] }));
    const run = createRunner({ url: "http://judge0/", fetch: fetcher, timeoutMs: 20, pollMs: 5 });
    await expect(run(submission, catalog.sum)).rejects.toMatchObject({ status: 504 });
    fetcher.mockClear();
    await expect(run({ ...submission, language: "constructor" }, catalog.sum)).rejects.toMatchObject({ status: 422 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("serves the real application adapter over HTTP", async () => {
    const run = createRunner({ url: "http://judge0/", fetch: backend() });
    const url = await listen(createJudgeServer({ token: auth, catalog, run }));
    vi.stubEnv("JUDGE_PROVIDER", "http"); vi.stubEnv("JUDGE_URL", `${url}/run`); vi.stubEnv("JUDGE_TOKEN", auth);
    setJudgeForTesting(null);
    expect(await getJudge().run(submission)).toMatchObject({ status: "judged", passed: 2, total: 2 });
    expect((await fetch(`${url}/healthz`)).status).toBe(200);
    expect((await fetch(`${url}/run`, { method: "POST" })).status).toBe(401);
  });

  it("rejects arbitrary execution options and unknown question IDs", async () => {
    const run = vi.fn().mockResolvedValue({ passed: 2, total: 2, verdict: "AC", message: "AC" });
    const url = await listen(createJudgeServer({ token: auth, catalog, run }));
    const post = (value: unknown) => fetch(`${url}/run`, { method: "POST", headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" }, body: JSON.stringify(value) });
    expect((await post({ ...submission, enable_network: true })).status).toBe(400);
    expect((await post({ ...submission, code: " " })).status).toBe(400);
    expect((await post({ ...submission, questionId: "constructor" })).status).toBe(404);
    expect((await post({ ...submission, code: "a".repeat(460000) })).status).toBe(413);
    expect(run).not.toHaveBeenCalled();
  });
  it("binds an AI Coding submission to exactly the expected private test version", async () => {
    const run = vi.fn().mockResolvedValue({ passed: 2, total: 2, verdict: "AC", message: "AC" });
    const url = await listen(createJudgeServer({ token: auth, catalog, run }));
    const post = (hash: string) => fetch(`${url}/run`, { method: "POST", headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" }, body: JSON.stringify({ ...submission, taskHash: hash }) });
    expect((await post("0".repeat(64))).status).toBe(409); expect(run).not.toHaveBeenCalled();
    const expected = taskHash(catalog.sum);
    expect(await (await post(expected)).json()).toMatchObject({ passed: 2, taskHash: expected });
  });

  it("caps concurrency and releases the slot after an execution failure", async () => {
    let release!: () => void;
    const started = new Promise<void>((resolve) => { release = resolve; });
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => { enter = resolve; });
    const run = vi.fn(async () => { enter(); await started; throw new JudgeFailure(502, "执行失败"); });
    const url = await listen(createJudgeServer({ token: auth, catalog, run, maxConcurrent: 1 }));
    const post = () => fetch(`${url}/run`, { method: "POST", headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" }, body: JSON.stringify(submission) });
    const first = post(); await entered;
    expect((await post()).status).toBe(429);
    release(); expect((await first).status).toBe(502);
    expect((await post()).status).toBe(502);
  });
});
