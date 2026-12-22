import { describe, expect, it, vi } from "vitest";
import { catalogSchema } from "../../services/judge/contracts";
import { createDockerRunner, type Command } from "../../services/judge/docker-runner";

const problem = catalogSchema.parse({ sum: { languages: { java: 62, cpp: 54 }, cases: [{ stdin: "1 2", expected: "3" }, { stdin: "2 2", expected: "4" }] } }).sum;
const request = { questionId: "sum", language: "java", code: "public class Main {}" };
const response = (value: unknown, code = 0) => ({ code, stdout: Buffer.from(JSON.stringify(value)), stderr: Buffer.alloc(0) });
function mockCommand(verdict = "OK", output = "3") {
  return vi.fn<Command>().mockImplementation(async (args) => args[0] === "rm" ? response({}) : response({ verdict, stdout: Buffer.from(output).toString("base64") }));
}
describe("local Docker execution", () => {
  it("runs each case in a fresh restricted container, keeps answers out and cleans up", async () => {
    const command = mockCommand();
    const result = await createDockerRunner({ command })(request, problem);
    expect(result).toMatchObject({ passed: 1, total: 2, verdict: "WA" });
    const runs = command.mock.calls.filter((c) => c[0][0] === "run");
    expect(runs).toHaveLength(2);
    const names = runs.map((c) => c[0][c[0].indexOf("--name") + 1]);
    expect(names[0]).not.toBe(names[1]);
    expect(runs[0][0]).toEqual(expect.arrayContaining(["--pull=never", "--network=none", "--read-only", "--cap-drop=ALL", "--pids-limit=64", "--user=10001:10001", "--security-opt=no-new-privileges:true"]));
    expect(runs[0][0].some((s) => s.includes("--volume") || s.includes("--mount") || s.includes("privileged"))).toBe(false);
    expect(JSON.parse(runs[0][1]!)).not.toHaveProperty("expected");
    expect(command.mock.calls.filter((c) => c[0][0] === "rm").map((c) => c[0][2])).toEqual(names);
  });
  it.each(["CE", "TLE", "RE", "OLE"])("maps %s to a real zero score", async (verdict) => {
    expect(await createDockerRunner({ command: mockCommand(verdict) })(request, problem)).toMatchObject({ passed: 0, total: 2, verdict });
  });
  it("executes for outputs with the same container per case and no comparison", async () => {
    const command = mockCommand("OK", "4\n");
    expect(await createDockerRunner({ command }).execute(request, problem)).toEqual([{ verdict: "OK", stdout: "4\n" }, { verdict: "OK", stdout: "4\n" }]);
    expect(await createDockerRunner({ command: mockCommand("TLE") }).execute(request, problem)).toEqual([{ verdict: "TLE" }, { verdict: "TLE" }]);
    expect(command.mock.calls.filter((c) => c[0][0] === "rm")).toHaveLength(2);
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
      if (args[0] === "run") return response({ verdict: "OK", stdout: Buffer.from("3").toString("base64") });
      return stalls-- > 0 ? hang(signal) : response({});
    });
    expect(await createDockerRunner({ command, cleanup: fast })(request, one)).toMatchObject({ passed: 1, total: 1, verdict: "AC" });
    expect(removals(command)).toEqual([["rm", "--force", nameOf(command)], ["rm", "--force", nameOf(command)]]);
  });

  it("keeps a timed-out case's own error when cleanup also stalls, and removes that exact name again later", async () => {
    const command = vi.fn<Command>(async (args, _input, signal) => hang(signal));
    const failure = createDockerRunner({ command, caseTimeoutMs: 30, cleanup: fast })(request, one);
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
    await expect(createDockerRunner({ command, caseTimeoutMs: 30, cleanup: fast })(request, one)).rejects.toMatchObject({ status: 504 });
    expect(removals(command)).toHaveLength(1);
    await vi.waitFor(() => expect(removals(command)).toHaveLength(2));
  });

  it("does not let a failed cleanup replace the original failure", async () => {
    const command = vi.fn<Command>(async (args) => args[0] === "run" ? response({}, 1) : { code: 1, stdout: Buffer.alloc(0), stderr: Buffer.from("daemon busy") });
    await expect(createDockerRunner({ command, cleanup: fast })(request, one)).rejects.toMatchObject({ status: 503, message: "本地执行器异常，请检查 Docker 和判题镜像" });
    expect(removals(command)).toHaveLength(3);
  });

  it("reports a cleanup that never succeeds after a clean run, within its bound", async () => {
    const command = vi.fn<Command>(async (args, _input, signal) => args[0] === "run" ? response({ verdict: "OK", stdout: "" }) : hang(signal));
    await expect(createDockerRunner({ command, cleanup: fast })(request, one)).rejects.toMatchObject({ status: 503, message: expect.stringContaining("未能清理") });
    expect(removals(command)).toHaveLength(3);
  });
});
