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
