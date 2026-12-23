import { beforeEach, describe, expect, it, vi } from "vitest";
import { judgeWatcher } from "@/lib/judge/progress";
import { judgeLines, type JudgeLine } from "@/lib/judge/stream";

vi.mock("@/features/practice/actions", () => ({ runCodeAction: vi.fn(), submitCodeAction: vi.fn() }));
vi.mock("@/features/exams/actions", () => ({ submitExamAction: vi.fn() }));
const { runCodeAction, submitCodeAction } = await import("@/features/practice/actions");
const { submitExamAction } = await import("@/features/exams/actions");
const { POST } = await import("@/app/api/judge/[task]/route");

const call = (task: string, body: unknown, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  POST(new Request(`http://localhost/api/judge/${task}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), ...init, headers: { Origin: "http://localhost", Host: "localhost", ...init.headers } }), { params: Promise.resolve({ task }) });
async function read(res: Response) {
  const lines: JudgeLine[] = [];
  for await (const line of judgeLines(res.body!)) lines.push(line);
  return lines;
}
/** Judges until it is told to stop. */
const forever = () => new Promise<never>((_, reject) => {
  const signal = judgeWatcher()?.signal;
  signal?.addEventListener("abort", () => reject(new Error("stopped")));
});

beforeEach(() => void vi.resetAllMocks());

describe("POST /api/judge/[task]", () => {
  it("streams the progress of an action, then its result", async () => {
    vi.mocked(submitCodeAction).mockImplementation(async () => {
      judgeWatcher()!.report({ done: 0, total: 600 });
      await new Promise((r) => setTimeout(r, 5));
      judgeWatcher()!.report({ done: 600, total: 600 });
      return { ok: true, data: { at: new Date(5) } } as never;
    });
    const res = await call("practice-submit", { code: "x" });
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    expect(await read(res)).toEqual([{ progress: { done: 0, total: 600 } }, { progress: { done: 600, total: 600 } }, { result: { ok: true, data: { at: new Date(5) } } }]);
    expect(submitCodeAction).toHaveBeenCalledWith({ code: "x" });
  });

  it("stops a practice run when its reader leaves, and lets an exam finish", async () => {
    let stopped = false;
    vi.mocked(runCodeAction).mockImplementation(() => forever().catch((e) => ((stopped = true), Promise.reject(e))));
    const run = await call("practice-run", {});
    await run.body!.cancel();
    await vi.waitFor(() => expect(stopped).toBe(true));

    let finished = false, signal: AbortSignal | undefined;
    vi.mocked(submitExamAction).mockImplementation(async () => {
      signal = judgeWatcher()!.signal;
      await new Promise((r) => setTimeout(r, 20));
      judgeWatcher()!.report({ done: 1, total: 2 });
      finished = true;
      return { ok: true, data: { autoSubmitted: true } };
    });
    const exam = await call("exam-submit", { examId: "e", timeUp: true, judged: [1] });
    await exam.body!.cancel();
    await vi.waitFor(() => expect(finished).toBe(true));
    expect(signal).toBeUndefined();
    expect(submitExamAction).toHaveBeenCalledWith("e", true, [1]);
  });

  it("refuses other origins, unknown tasks and what is not JSON", async () => {
    expect((await call("practice-run", {}, { headers: { Origin: "https://elsewhere.example" } })).status).toBe(403);
    expect((await call("toString", {})).status).toBe(404);
    expect((await call("practice-run", "{")).status).toBe(400);
    expect(runCodeAction).not.toHaveBeenCalled();
  });
});
