import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getJudge, judgeCode, setJudgeForTesting } from "@/lib/judge";

const servers: Server[] = [];
const token = "local-test-token-".repeat(3);
const request = { questionId: "sum", language: "cpp", code: "int main(){}" };
async function serve(status: number, data: unknown, hang = false) {
  const called = vi.fn();
  const server = createServer((req, res) => {
    called(req.headers.authorization);
    req.resume();
    if (!hang) { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); }
  });
  servers.push(server); server.listen(0, "127.0.0.1"); await once(server, "listening");
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/run`, called };
}
function configure(remote: string, local: string) {
  vi.stubEnv("JUDGE_PROVIDER", "http"); vi.stubEnv("JUDGE_URL", remote); vi.stubEnv("JUDGE_LOCAL_URL", local);
  vi.stubEnv("JUDGE_TOKEN", "remote-secret"); vi.stubEnv("JUDGE_LOCAL_TOKEN", token);
  vi.stubEnv("JUDGE_REMOTE_TIMEOUT_MS", "100"); setJudgeForTesting(null);
}
afterEach(async () => {
  setJudgeForTesting(null); vi.unstubAllEnvs();
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => { s.close(() => resolve()); s.closeAllConnections(); })));
});

describe("remote to local failover", () => {
  it.each([429, 500, 502, 503, 504])("falls back on remote HTTP %i with separate authentication", async (status) => {
    const remote = await serve(status, {}), local = await serve(200, { passed: 1, total: 2 });
    configure(remote.url, local.url);
    expect(await getJudge().run(request)).toMatchObject({ status: "judged", passed: 1, total: 2, source: "local" });
    expect(remote.called).toHaveBeenCalledWith("Bearer remote-secret");
    expect(local.called).toHaveBeenCalledWith(`Bearer ${token}`);
  });
  it("aborts an unresponsive remote and returns a real local grade", async () => {
    const remote = await serve(200, {}, true), local = await serve(200, { passed: 2, total: 2 });
    configure(remote.url, local.url);
    expect(await judgeCode(request)).toEqual({ correct: true, score: 1 });
    expect(local.called).toHaveBeenCalledTimes(1);
  });
  it("uses local execution after a refused connection or corrupt response", async () => {
    const remote = await serve(200, { passed: "2", total: 2 }), local = await serve(200, { passed: 2, total: 2 });
    configure(remote.url, local.url);
    expect(await getJudge().run(request)).toMatchObject({ source: "local" });
    setJudgeForTesting(null);
    remote.called.mockClear();
    const server = servers[0]; server.close(); server.closeAllConnections(); await once(server, "close");
    expect(await getJudge().run(request)).toMatchObject({ source: "local" });
    expect(local.called).toHaveBeenCalledTimes(2);
  });
  it.each([400, 401, 403, 404, 422])("does not mask remote HTTP %i configuration or validation failures", async (status) => {
    const remote = await serve(status, {}), local = await serve(200, { passed: 2, total: 2 });
    configure(remote.url, local.url);
    expect(await getJudge().run(request)).toMatchObject({ status: "error", retryable: false });
    expect(local.called).not.toHaveBeenCalled();
  });
  it("runs MySQL on the local service when the remote one has none, and keeps the remote for the rest", async () => {
    const remote = await serve(422, {}), local = await serve(200, { results: [{ verdict: "OK", stdout: "1\n" }] });
    configure(remote.url, local.url);
    const task = { cpuSeconds: 1, wallSeconds: 2, memoryKb: 64_000, comparison: "tokens" as const, languages: { mysql: 1 }, cases: [{ stdin: "", expected: "" }] };
    expect(await getJudge().execute!({ questionId: "q", language: "mysql", code: "SELECT 1", task })).toMatchObject({ status: "executed", source: "local" });
    expect(await getJudge().execute!({ questionId: "q", language: "cpp", code: "", task })).toMatchObject({ status: "error", retryable: false });
    expect(remote.called).toHaveBeenCalledTimes(2);
    vi.stubEnv("JUDGE_LOCAL_URL", ""); setJudgeForTesting(null);
    expect(await getJudge().execute!({ questionId: "q", language: "mysql", code: "SELECT 1", task })).toMatchObject({ status: "error", message: expect.stringContaining("Judge0") });
  });
  it("keeps wrong answers and compiler/runtime/time-limit grades authoritative", async () => {
    const remote = await serve(200, { passed: 0, total: 4, message: "TLE" }), local = await serve(200, { passed: 4, total: 4 });
    configure(remote.url, local.url);
    expect(await getJudge().run(request)).toMatchObject({ source: "remote", passed: 0 });
    expect(local.called).not.toHaveBeenCalled();
  });
  it("opens the circuit for 30 seconds then probes the recovered remote", async () => {
    const remote = await serve(503, {}), local = await serve(200, { passed: 2, total: 2 });
    configure(remote.url, local.url);
    await getJudge().run(request); await getJudge().run(request);
    expect(remote.called).toHaveBeenCalledTimes(1);
    const now = Date.now(); const clock = vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
    try {
      await getJudge().run(request);
      servers[0].removeAllListeners("request");
      servers[0].on("request", (req, res) => { req.resume(); res.end(JSON.stringify({ passed: 0, total: 2 })); });
      clock.mockReturnValue(now + 62_000);
      expect(await getJudge().run(request)).toMatchObject({ source: "remote", passed: 0 });
      expect(local.called).toHaveBeenCalledTimes(3);
    } finally { clock.mockRestore(); }
    expect(remote.called).toHaveBeenCalledTimes(2);
  });
  it("supports local-only operation and never invents a zero score if both services fail", async () => {
    const local = await serve(503, {}); configure("", local.url);
    vi.stubEnv("JUDGE_PROVIDER", "none"); setJudgeForTesting(null);
    expect(getJudge().available).toBe(true); expect(await judgeCode(request)).toBeNull();
    expect(local.called).toHaveBeenCalledTimes(1);
  });
  it("rejects non-loopback local addresses and missing local tokens", () => {
    configure("http://remote/run", "http://example.com/run");
    expect(() => getJudge()).toThrow("loopback");
    vi.stubEnv("JUDGE_LOCAL_URL", "http://127.0.0.1:4011/run"); vi.stubEnv("JUDGE_LOCAL_TOKEN", "short");
    expect(() => getJudge()).toThrow();
  });
  it("runs code for outputs next to /run, failing over like judging and explaining an older service", async () => {
    const task = { languages: { cpp: 54 }, comparison: "exact" as const, cpuSeconds: 1, wallSeconds: 1, memoryKb: 65536, cases: [{ stdin: "1", expected: "" }, { stdin: "2", expected: "" }] };
    const paths: string[] = [];
    const local = createServer((req, res) => {
      paths.push(req.url ?? ""); req.resume();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ results: [{ verdict: "OK", stdout: "1\n" }, { verdict: "TLE" }] }));
    });
    servers.push(local); local.listen(0, "127.0.0.1"); await once(local, "listening");
    const remote = await serve(503, {});
    configure(remote.url, `http://127.0.0.1:${(local.address() as AddressInfo).port}/run`);
    expect(await getJudge().execute!({ ...request, task })).toEqual({ status: "executed", source: "local", results: [{ verdict: "OK", stdout: "1\n" }, { verdict: "TLE" }] });
    expect(paths).toEqual(["/execute"]);
    // A result per input, or none.
    expect(await getJudge().execute!({ ...request, task: { ...task, cases: task.cases.slice(0, 1) } })).toMatchObject({ status: "error" });
    // Remote only, and an older service without /execute.
    const old = await serve(404, {}); configure(old.url, "");
    expect(await getJudge().execute!({ ...request, task })).toMatchObject({ status: "error", message: expect.stringContaining("JUDGE_ALLOW_INLINE_TASKS") });
  });
});

describe("running many cases with a time budget", () => {
  const task = (n: number) => ({ languages: { cpp: 54 }, cases: Array.from({ length: n }, (_, i) => ({ stdin: `${i}`, expected: "" })), comparison: "tokens" as const, cpuSeconds: 1, wallSeconds: 4, memoryKb: 131072 });
  const ran = (n: number) => ({ results: Array.from({ length: n }, () => ({ verdict: "OK", stdout: "1", timeMs: 3 })) });
  /** A service that answers each request with `reply`. */
  async function service(reply: (body: { budgetMs?: number; task: { cases: unknown[] } }) => { status: number; data: unknown }) {
    const bodies: { budgetMs?: number; cases: number }[] = [];
    const server = createServer((req, res) => {
      let text = "";
      req.on("data", (d) => (text += d));
      req.on("end", () => {
        const body = JSON.parse(text);
        bodies.push({ budgetMs: body.budgetMs, cases: body.task.cases.length });
        const { status, data } = reply(body);
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      });
    });
    servers.push(server); server.listen(0, "127.0.0.1"); await once(server, "listening");
    vi.stubEnv("JUDGE_PROVIDER", "http"); vi.stubEnv("JUDGE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/run`); vi.stubEnv("JUDGE_LOCAL_URL", "");
    setJudgeForTesting(null);
    return bodies;
  }
  const execute = (n: number, budgetMs?: number) => getJudge().execute!({ ...request, task: task(n), ...(budgetMs ? { budgetMs } : {}) });

  it("takes the first results of many, but wants all of them without a budget", async () => {
    await service(() => ({ status: 200, data: ran(7) }));
    expect(await execute(200, 4000)).toMatchObject({ status: "executed", results: { length: 7 } });
    expect(await execute(200)).toMatchObject({ status: "error" });
    expect(await execute(5, 4000)).toMatchObject({ status: "error" });
  });
  it("sends an older service ten cases without a budget, and remembers that", async () => {
    const bodies = await service((body) => (body.budgetMs ? { status: 400, data: {} } : { status: 200, data: ran(body.task.cases.length) }));
    expect(await execute(200, 4000)).toMatchObject({ status: "executed", results: { length: 10 } });
    expect(await execute(3, 4000)).toMatchObject({ status: "executed", results: { length: 3 } });
    expect(bodies).toEqual([{ budgetMs: 4000, cases: 200 }, { budgetMs: undefined, cases: 10 }, { budgetMs: undefined, cases: 3 }]);
  });
  it("tells a busy service from a broken one", async () => {
    await service(() => ({ status: 429, data: {} }));
    expect(await execute(5, 4000)).toMatchObject({ status: "error", busy: true });
    await service(() => ({ status: 500, data: {} }));
    expect(await execute(5, 4000)).not.toHaveProperty("busy");
  });
});
