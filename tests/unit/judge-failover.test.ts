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
