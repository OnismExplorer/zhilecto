import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { catalogSchema } from "../../services/judge/contracts";
import { createDockerRunner, dockerCommand, type Command } from "../../services/judge/docker-runner";

const problem = catalogSchema.parse({ sum: { languages: { java: 62, cpp: 54 }, cases: [{ stdin: "1 2", expected: "3" }, { stdin: "2 2", expected: "4" }] } }).sum;
const request = { questionId: "sum", language: "java", code: "public class Main {}" };
type Said = { verdict: string; stdout?: string; message?: string; timeMs?: number };
type WorkerRequest = { inputs: string[]; seconds: number; stopAfterTimeouts: number };
const response = (code = 0, stdout = "") => ({ code, stdout: Buffer.from(stdout), stderr: Buffer.alloc(0) });
/** What the worker in a container prints: a line per case. */
const lines = (said: Said[]) => said.map((o, i) => `${JSON.stringify({ case: i, ...o, stdout: Buffer.from(o.stdout ?? "").toString("base64") })}\n`).join("");
/** A docker CLI whose containers answer with `reply` (the outcomes, or the whole result). */
function dockerWith(reply: (asked: WorkerRequest, container: number) => Said[] | ReturnType<typeof response>) {
  let containers = 0;
  return vi.fn<Command>(async (args, input) => {
    if (args[0] !== "run") return response();
    const r = reply(JSON.parse(input!), containers++);
    return Array.isArray(r) ? response(0, lines(r)) : r;
  });
}
const mockCommand = (verdict = "OK", stdout = "3") => dockerWith((asked) => (verdict === "CE" ? [{ verdict }] : asked.inputs.map(() => ({ verdict, ...(verdict === "OK" ? { stdout } : {}) }))));
const runsOf = (command: ReturnType<typeof dockerWith>) => command.mock.calls.filter((c) => c[0][0] === "run");
describe("local Docker execution", () => {
  it("runs a submission's cases in one fresh restricted container, keeps answers out and cleans up", async () => {
    const command = mockCommand();
    const run = createDockerRunner({ command });
    const result = await run(request, problem);
    expect(result).toMatchObject({ passed: 1, total: 2, verdict: "WA" });
    await run(request, problem);
    const runs = runsOf(command);
    expect(runs).toHaveLength(2);
    const names = runs.map((c) => c[0][c[0].indexOf("--name") + 1]);
    expect(names[0]).not.toBe(names[1]);
    expect(runs[0][0]).toEqual(expect.arrayContaining(["--pull=never", "--network=none", "--read-only", "--cap-drop=ALL", "--pids-limit=64", "--user=10001:10001", "--security-opt=no-new-privileges:true"]));
    expect(runs[0][0].some((s) => s.includes("--volume") || s.includes("--mount") || s.includes("privileged"))).toBe(false);
    expect(JSON.parse(runs[0][1]!)).toMatchObject({ inputs: ["1 2", "2 2"], stopAfterTimeouts: 3 });
    expect(runs[0][1]).not.toContain("expected");
    expect(command.mock.calls.filter((c) => c[0][0] === "rm").map((c) => c[0][2])).toEqual(names);
  });
  it.each(["CE", "TLE", "RE", "OLE"])("maps %s to a real zero score", async (verdict) => {
    expect(await createDockerRunner({ command: mockCommand(verdict) })(request, problem)).toMatchObject({ passed: 0, total: 2, verdict });
  });
  it("goes on in a new container after one that ran out of memory, and only then", async () => {
    const many = { ...problem, cases: Array.from({ length: 5 }, (_, i) => ({ stdin: String(i), expected: String(i) })) };
    // The first container dies at its third case, in the middle of a line.
    const command = dockerWith((asked, n) => (n === 0 ? response(137, `${lines([{ verdict: "OK", stdout: "0" }, { verdict: "OK", stdout: "1" }])}{"case":2,"ver`) : asked.inputs.map((stdout) => ({ verdict: "OK", stdout }))));
    const outcomes = await createDockerRunner({ command }).execute(request, many);
    expect(outcomes.map((o) => o.stdout ?? o.verdict)).toEqual(["0", "1", "RE", "3", "4"]);
    expect(outcomes[2].message).toContain("超出内存限制");
    expect(runsOf(command).map((c) => (JSON.parse(c[1]!) as WorkerRequest).inputs)).toEqual([["0", "1", "2", "3", "4"], ["3", "4"]]);
    // Only the first cases of a submission end it by all timing out.
    expect((JSON.parse(runsOf(command)[1][1]!) as WorkerRequest).stopAfterTimeouts).toBe(0);
  });
  it("answers with the cases it got to when asked for only so long, and with every case otherwise", async () => {
    const many = { ...problem, cases: Array.from({ length: 6 }, (_, i) => ({ stdin: String(i), expected: "" })) };
    // A container that takes two cases at a time, as when its time is up.
    const two = () => dockerWith((asked) => asked.inputs.slice(0, 2).map((stdout) => ({ verdict: "OK", stdout })));
    const all = two(), some = two();
    expect(await createDockerRunner({ command: all }).execute(request, many)).toHaveLength(6);
    expect(runsOf(all)).toHaveLength(3);
    const clock = vi.spyOn(Date, "now");
    const now = Date.now();
    clock.mockReturnValueOnce(now).mockReturnValueOnce(now).mockReturnValue(now + 5000);
    try {
      expect(await createDockerRunner({ command: some }).execute({ ...request, budgetMs: 4000 }, many)).toHaveLength(2);
    } finally { clock.mockRestore(); }
    expect((JSON.parse(runsOf(some)[0][1]!) as WorkerRequest).seconds).toBe(4);
  });
  it("starts a container whatever fraction of a second is left", async () => {
    const clock = vi.spyOn(Date, "now");
    try {
      for (let late = 0; late < 40; late++) {
        const now = 1_800_000_000_000;
        clock.mockReset().mockReturnValueOnce(now).mockReturnValue(now + late);
        expect(await createDockerRunner({ command: mockCommand() }).execute({ ...request, budgetMs: 4000 }, problem)).toHaveLength(2);
      }
    } finally { clock.mockRestore(); }
  });
  it("fills in the rest after a compile error or three timeouts, unless asked for what ran", async () => {
    const many = { ...problem, cases: Array.from({ length: 6 }, () => problem.cases[0]) };
    const tle = () => dockerWith(() => [{ verdict: "TLE" }, { verdict: "TLE" }, { verdict: "TLE" }]);
    const filled = await createDockerRunner({ command: tle() }).execute(request, many);
    expect(filled).toHaveLength(6);
    expect(filled[5]).toMatchObject({ verdict: "TLE", message: expect.stringContaining("没有再运行") });
    expect(await createDockerRunner({ command: tle() }).execute({ ...request, budgetMs: 4000 }, many)).toHaveLength(3);
    expect(await createDockerRunner({ command: mockCommand("CE") }).execute({ ...request, budgetMs: 4000 }, many)).toEqual([{ verdict: "CE" }]);
  });
  describe("with containers to spare", () => {
    const cases = (n: number) => ({ ...problem, cases: Array.from({ length: n }, (_, i) => ({ stdin: String(i), expected: String(i) })) });
    const echo = () => dockerWith((asked) => asked.inputs.map((stdout) => ({ verdict: "OK", stdout })));
    const inputsOf = (command: ReturnType<typeof dockerWith>) => runsOf(command).map((c) => (JSON.parse(c[1]!) as WorkerRequest).inputs);

    it("shares many cases among them, and keeps their order", async () => {
      const command = echo();
      const outcomes = await createDockerRunner({ command, containers: 3 }).execute(request, cases(100));
      expect(outcomes.map((o) => Number(o.stdout))).toEqual(Array.from({ length: 100 }, (_, i) => i));
      expect(inputsOf(command).map((x) => [x.length, x[0], x[1]])).toEqual([[34, "0", "3"], [33, "1", "4"], [33, "2", "5"]]);
      // A few cases are not worth compiling twice.
      const few = echo();
      await createDockerRunner({ command: few, containers: 3 }).execute(request, cases(15));
      expect(runsOf(few)).toHaveLength(1);
    });

    it("gives every request one, and what is free to the first", async () => {
      let release = () => {};
      const open = new Promise<void>((r) => { release = r; });
      const inner = echo();
      const command = vi.fn<Command>(async (args, input) => { if (args[0] === "run") await open; return inner(args, input); });
      const { execute } = createDockerRunner({ command, containers: 3 });
      const both = [execute(request, cases(100)), execute(request, cases(100))];
      await vi.waitFor(() => expect(command.mock.calls.filter((c) => c[0][0] === "run")).toHaveLength(4));
      release();
      expect((await Promise.all(both)).map((o) => o.length)).toEqual([100, 100]);
      // All are free again.
      command.mockClear();
      await execute(request, cases(100));
      expect(command.mock.calls.filter((c) => c[0][0] === "run")).toHaveLength(3);
    });

    it("answers with the first cases without a gap when time is up", async () => {
      // One container is slower: it got to two of its cases, the others to four.
      const command = dockerWith((asked) => asked.inputs.slice(0, asked.inputs[0] === "1" ? 2 : 4).map((stdout) => ({ verdict: "OK", stdout })));
      const clock = vi.spyOn(Date, "now");
      const now = Date.now();
      let runs = 0;
      command.mockImplementation(((inner) => async (...a: Parameters<Command>) => { const r = await inner(...a); if (a[0][0] === "run" && ++runs === 3) clock.mockReturnValue(now + 5000); return r; })(command.getMockImplementation()!));
      clock.mockReturnValue(now);
      try {
        const outcomes = await createDockerRunner({ command, containers: 3 }).execute({ ...request, budgetMs: 4000 }, cases(100));
        expect(outcomes.map((o) => o.stdout)).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
      } finally { clock.mockRestore(); }
    });

    it("stops when the first cases all time out, not when only those of one container do", async () => {
      // Whoever is first goes on in a new container, which ends as soon as the others have timed out too.
      const all = vi.fn<Command>(async (args, input, signal) => {
        if (args[0] !== "run") return response();
        const asked = JSON.parse(input!) as WorkerRequest;
        if (asked.stopAfterTimeouts) return response(0, lines(asked.inputs.slice(0, asked.stopAfterTimeouts).map(() => ({ verdict: "TLE" }))));
        return new Promise((_, reject) => { const stop = () => reject(new Error("Docker command aborted")); if (signal!.aborted) stop(); else signal!.addEventListener("abort", stop); });
      });
      const stopped = await createDockerRunner({ command: all, containers: 3 }).execute(request, cases(60));
      expect(stopped).toHaveLength(60);
      expect(stopped.every((o) => o.verdict === "TLE")).toBe(true);
      expect(stopped[59].message).toContain("没有再运行");
      const some = dockerWith((asked) => (asked.stopAfterTimeouts && asked.inputs[0] === "1" ? [{ verdict: "TLE" }] : asked.inputs.map((stdout) => ({ verdict: "OK", stdout }))));
      const outcomes = await createDockerRunner({ command: some, containers: 3 }).execute(request, cases(60));
      expect(outcomes.map((o) => o.verdict)).toEqual(Array.from({ length: 60 }, (_, i) => (i === 1 ? "TLE" : "OK")));
      const broken = await createDockerRunner({ command: mockCommand("CE"), containers: 3 }).execute({ ...request, budgetMs: 4000 }, cases(60));
      expect(broken[0]).toEqual({ verdict: "CE" });
    });

    it("ends the other containers when one fails, and says why it failed", async () => {
      const ended: string[] = [];
      const command = vi.fn<Command>(async (args, input, signal) => {
        if (args[0] !== "run") return response();
        const first = (JSON.parse(input!) as WorkerRequest).inputs[0];
        if (first === "1") return response(125);
        return new Promise((_, reject) => signal!.addEventListener("abort", () => { ended.push(first); reject(new Error("Docker command aborted")); }));
      });
      await expect(createDockerRunner({ command, containers: 3 })(request, cases(60))).rejects.toMatchObject({ status: 503, message: expect.stringContaining("本地执行器异常") });
      expect(ended.sort()).toEqual(["0", "2"]);
      expect(command.mock.calls.filter((c) => c[0][0] === "rm")).toHaveLength(3);
    });
  });
  it("refuses lines that are not the worker's, in order", async () => {
    const wrong = [
      () => response(0, lines([{ verdict: "OK" }, { verdict: "OK" }, { verdict: "OK" }])),
      () => response(0, `${JSON.stringify({ case: 1, verdict: "OK", stdout: "" })}\n`),
      () => response(0, "AC\n"),
      () => response(0, ""),
    ];
    for (const reply of wrong) await expect(createDockerRunner({ command: dockerWith(reply) })(request, problem)).rejects.toMatchObject({ status: 503 });
  });
  it("executes for outputs without a comparison", async () => {
    const command = mockCommand("OK", "4\n");
    expect(await createDockerRunner({ command }).execute(request, problem)).toEqual([{ verdict: "OK", stdout: "4\n" }, { verdict: "OK", stdout: "4\n" }]);
    expect(await createDockerRunner({ command: mockCommand("TLE") }).execute(request, problem)).toEqual([{ verdict: "TLE" }, { verdict: "TLE" }]);
    expect(command.mock.calls.filter((c) => c[0][0] === "rm")).toHaveLength(1);
  });
  it("cleans up even on cancellation or CLI failure without returning a false grade", async () => {
    const command = mockCommand(); command.mockRejectedValueOnce(new Error("docker unavailable"));
    await expect(createDockerRunner({ command })(request, problem)).rejects.toMatchObject({ status: 503 });
    expect(command.mock.calls[1][0].slice(0, 2)).toEqual(["rm", "--force"]);
    const controller = new AbortController(); controller.abort(); command.mockClear();
    await expect(createDockerRunner({ command })(request, problem, controller.signal)).rejects.toMatchObject({ status: 504 });
    expect(command).not.toHaveBeenCalled();
  });
  it("rejects unsupported languages and untrusted image arguments", async () => {
    const command = mockCommand();
    await expect(createDockerRunner({ command })({ ...request, language: "other" }, problem)).rejects.toMatchObject({ status: 422 });
    expect(command).not.toHaveBeenCalled();
    expect(() => createDockerRunner({ image: "--privileged evil" })).toThrow();
  });

});

describe("local Docker cleanup when the CLI stalls", () => {
  const fast = { attempts: 3, timeoutMs: 20, delayMs: 1, resweepMs: [30] };
  const one = { ...problem, cases: [problem.cases[0]] };
  /** A docker CLI that hangs until its signal fires (as `docker` does when the daemon stalls). */
  const hang = (signal?: AbortSignal) => new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(new Error("Docker command aborted")), { once: true }));
  const nameOf = (command: ReturnType<typeof vi.fn<Command>>) => { const run = command.mock.calls.find((c) => c[0][0] === "run")![0]; return run[run.indexOf("--name") + 1]; };
  const removals = (command: ReturnType<typeof vi.fn<Command>>) => command.mock.calls.filter((c) => c[0][0] !== "run").map((c) => c[0]);

  it("retries removing its own container when `docker rm` hangs once, and keeps the grade", async () => {
    let stalls = 1;
    const command = vi.fn<Command>(async (args, _input, signal) => {
      if (args[0] === "run") return response(0, lines([{ verdict: "OK", stdout: "3" }]));
      return stalls-- > 0 ? hang(signal) : response();
    });
    expect(await createDockerRunner({ command, cleanup: fast })(request, one)).toMatchObject({ passed: 1, total: 1, verdict: "AC" });
    expect(removals(command)).toEqual([["rm", "--force", nameOf(command)], ["rm", "--force", nameOf(command)]]);
  });

  it("keeps a timed-out container's own error when cleanup also stalls, and removes that exact name again later", async () => {
    const command = vi.fn<Command>(async (args, _input, signal) => hang(signal));
    const failure = createDockerRunner({ command, containerTimeoutMs: 30, cleanup: fast })(request, one);
    await expect(failure).rejects.toMatchObject({ status: 504, message: expect.stringContaining("秒内没有运行完") });
    const name = nameOf(command);
    expect(removals(command)).toEqual(Array(3).fill(["rm", "--force", name]));
    // The daemon may still be creating it: one more removal of the same name, nothing broader.
    await vi.waitFor(() => expect(removals(command)).toHaveLength(4));
    expect(removals(command).every((args) => args.join(" ") === `rm --force ${name}`)).toBe(true);
  });

  it("re-removes a name the killed CLI may still be creating, even when `rm` first finds nothing", async () => {
    const command = vi.fn<Command>(async (args, _input, signal) =>
      args[0] === "run" ? hang(signal) : { code: 1, stdout: Buffer.alloc(0), stderr: Buffer.from("Error response from daemon: No such container") });
    await expect(createDockerRunner({ command, containerTimeoutMs: 30, cleanup: fast })(request, one)).rejects.toMatchObject({ status: 504 });
    expect(removals(command)).toHaveLength(1);
    await vi.waitFor(() => expect(removals(command)).toHaveLength(2));
  });

  it("does not let a failed cleanup replace the original failure", async () => {
    const command = vi.fn<Command>(async (args) => args[0] === "run" ? response(1) : { code: 1, stdout: Buffer.alloc(0), stderr: Buffer.from("daemon busy") });
    await expect(createDockerRunner({ command, cleanup: fast })(request, one)).rejects.toMatchObject({ status: 503, message: "本地执行器异常，请检查 Docker 和判题镜像" });
    expect(removals(command)).toHaveLength(3);
  });

  it("reports a cleanup that never succeeds after a clean run, within its bound", async () => {
    const command = vi.fn<Command>(async (args, _input, signal) => args[0] === "run" ? response(0, lines([{ verdict: "OK" }])) : hang(signal));
    await expect(createDockerRunner({ command, cleanup: fast })(request, one)).rejects.toMatchObject({ status: 503, message: expect.stringContaining("未能清理") });
    expect(removals(command)).toHaveLength(3);
  });
});

describe.skipIf(process.platform === "win32")("the docker CLI", () => {
  it("is ended at once when it is cancelled, although `docker run` ignores a polite request", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "zhilecto-docker-"));
    try {
      writeFileSync(path.join(dir, "docker"), "#!/usr/bin/env node\nprocess.on('SIGTERM', () => {}); process.stdout.write('up'); setTimeout(() => {}, 8000);\n", { mode: 0o755 });
      vi.stubEnv("PATH", `${dir}${path.delimiter}${process.env.PATH}`);
      const started = Date.now();
      await expect(dockerCommand(["run"], "", AbortSignal.timeout(1000))).rejects.toThrow("aborted");
      expect(Date.now() - started).toBeLessThan(4000);
      // Printing more than allowed ends it too.
      await expect(dockerCommand(["run"], "", undefined, 1)).rejects.toThrow("too large");
      expect(Date.now() - started).toBeLessThan(6000);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
