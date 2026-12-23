import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { createQuestion } from "@/features/questions/service";
import { createSubmission, cancelSubmission, getSubmission, publicReport } from "@/features/ai-coding/service";
import { runNextSubmission } from "@/features/ai-coding/worker";
import { taskManifest } from "@/features/ai-coding/catalog";
import { setJudgeForTesting, type ExecuteRequest } from "@/lib/judge";
import { RESULT_MARK } from "@/lib/coding-function";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
afterEach(() => { vi.unstubAllEnvs(); setJudgeForTesting(null); });
async function setup() {
  const owner = await createUser();
  const q = await withUser(owner, (tx) => createQuestion(tx, owner, { ...QUESTION, type: "coding", prompt: "private-task-statement-not-for-model", answerKey: { language: "python", starter: "# starter" } }));
  await mkdir(".tmp", { recursive: true });
  const file = `.tmp/coding-catalog-${process.env.DATABASE_DRIVER}.json`;
  await writeFile(file, JSON.stringify({ [q.id]: { languages: { python: 71 }, cases: Array.from({ length: 10 }, (_, i) => ({ stdin: String(i), expected: String(i) })) } }));
  vi.stubEnv("AI_CODING_CATALOG_PATH", file); vi.stubEnv("AI_CODING_MODEL", "fixed-test-model"); vi.stubEnv("AI_CODING_API_KEY", "not-a-real-key");
  const input = { requestId: randomUUID(), questionId: q.id, mode: "prompt" as const, content: "Write a Python echo program", trials: 5 };
  return { owner, q, input, manifest: await taskManifest(q.id, "python"), file };
}
describe("AI Coding persistent evaluation", () => {
  it("reserves once, fences concurrent workers and stores independently generated grades", async () => {
    const { owner, input, manifest } = await setup();
    const first = await withUser(owner, (tx) => createSubmission(tx, input));
    expect((await withUser(owner, (tx) => createSubmission(tx, input))).id).toBe(first.id);
    await expect(withUser(owner, (tx) => createSubmission(tx, { ...input, content: "different" }))).rejects.toMatchObject({ status: 409 });
    const [{ n }] = await withUser(owner, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE ${tx.owner()}`);
    expect(n).toBe(5);
    const generate = vi.fn().mockResolvedValue({ code: "print(input())", inputTokens: 10, outputTokens: 20 });
    const grades = [10, 10, 9, 8, 10]; let cursor = 0;
    const judge = vi.fn(async () => ({ status: "judged" as const, passed: grades[cursor++], total: 10, taskHash: manifest.taskHash, source: "local" as const }));
    await Promise.all([runNextSubmission(owner, { generate, judge }), runNextSubmission(owner, { generate, judge })]);
    const report = publicReport((await withUser(owner, (tx) => getSubmission(tx, first.id)))!);
    expect(report).toMatchObject({ status: "completed", validTrials: 5, fullySolvedRate: 0.6 });
    expect(report.meanCasePassRate).toBeCloseTo(0.94);
    expect(generate).toHaveBeenCalledTimes(5); expect(judge).toHaveBeenCalledTimes(5);
    for (const call of generate.mock.calls) {
      expect(call[1]).toBe(input.content); expect(call[2]).toBe("python"); expect(call[3]).toBe("# starter");
      expect(JSON.stringify(call)).not.toContain("private-task-statement-not-for-model");
    }
    expect(JSON.stringify(report)).not.toContain("not-a-real-key");
    expect(report).not.toHaveProperty("leaseToken");
  });
  it("uses the full denominator for malformed generated artifacts", async () => {
    const { owner, input } = await setup();
    const job = await withUser(owner, (tx) => createSubmission(tx, { ...input, trials: 1 }));
    const judge = vi.fn();
    await runNextSubmission(owner, { generate: async () => ({ code: null, inputTokens: 1, outputTokens: 10 }), judge });
    const report = publicReport((await withUser(owner, (tx) => getSubmission(tx, job.id)))!);
    expect(report).toMatchObject({ status: "completed", validTrials: 1, meanCasePassRate: 0, fullySolvedRate: 0 });
    expect(report.trials[0]).toMatchObject({ total: 10, outcome: "invalid_artifact" }); expect(judge).not.toHaveBeenCalled();
  });
  it("judges artifacts without model credentials and treats executor failure as infrastructure", async () => {
    const { owner, input } = await setup(); vi.stubEnv("AI_CODING_MODEL", ""); vi.stubEnv("AI_CODING_API_KEY", "");
    const job = await withUser(owner, (tx) => createSubmission(tx, { ...input, mode: "artifact", trials: 1 }));
    const generate = vi.fn();
    await runNextSubmission(owner, { generate, judge: async () => ({ status: "error", message: "offline" }) });
    const report = publicReport((await withUser(owner, (tx) => getSubmission(tx, job.id)))!);
    expect(report).toMatchObject({ status: "infra_failed", validTrials: 0, meanCasePassRate: null }); expect(generate).not.toHaveBeenCalled();
  });
  it("keeps submissions isolated and rejects missing or archived questions", async () => {
    const { owner, input, q } = await setup(); const other = await createUser("other");
    const job = await withUser(owner, (tx) => createSubmission(tx, input));
    expect(await withUser(other, (tx) => getSubmission(tx, job.id))).toBeNull();
    expect(await withUser(other, (tx) => cancelSubmission(tx, job.id))).toBeNull();
    await expect(withUser(other, (tx) => createSubmission(tx, { ...input, requestId: randomUUID() }))).rejects.toMatchObject({ status: 404 });
    await withUser(owner, (tx) => tx`UPDATE questions SET archived_at=${tx.now} WHERE ${tx.owner()} AND id=${q.id}`);
    await expect(withUser(owner, (tx) => createSubmission(tx, { ...input, requestId: randomUUID() }))).rejects.toMatchObject({ status: 404 });
    const [{ n }] = await withUser(owner, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE ${tx.owner()}`); expect(n).toBe(5);
  });
  it("cancels queued work, blocks late checkpoints and does not replay a crashed model call", async () => {
    const { owner, input } = await setup();
    const queued = await withUser(owner, (tx) => createSubmission(tx, input));
    await withUser(owner, (tx) => cancelSubmission(tx, queued.id));
    expect(await runNextSubmission(owner)).toBe(false);
    const running = await withUser(owner, (tx) => createSubmission(tx, { ...input, requestId: randomUUID() }));
    await runNextSubmission(owner, { judge: vi.fn(), generate: async () => {
      await withUser(owner, (tx) => cancelSubmission(tx, running.id));
      return { code: null, inputTokens: 1, outputTokens: 1 };
    } });
    expect(await withUser(owner, (tx) => getSubmission(tx, running.id))).toMatchObject({ status: "cancelled", trials: [] });
    const crashed = await withUser(owner, (tx) => createSubmission(tx, { ...input, requestId: randomUUID() }));
    await withUser(owner, (tx) => tx`UPDATE ai_coding_submissions SET status='running',lease_token=${randomUUID()},lease_until=${new Date(0)} WHERE ${tx.owner()} AND id=${crashed.id}`);
    const generate = vi.fn(); expect(await runNextSubmission(owner, { generate })).toBe(false); expect(generate).not.toHaveBeenCalled();
    expect(await withUser(owner, (tx) => getSubmission(tx, crashed.id))).toMatchObject({ status: "infra_failed" });
  });
  it("rejects changed test versions, including a mismatching remote result", async () => {
    const { owner, input, file } = await setup();
    const job = await withUser(owner, (tx) => createSubmission(tx, { ...input, mode: "artifact", trials: 1 }));
    await runNextSubmission(owner, { judge: async () => ({ status: "judged", passed: 10, total: 10, taskHash: "0".repeat(64) }) });
    expect(await withUser(owner, (tx) => getSubmission(tx, job.id))).toMatchObject({ status: "infra_failed", trials: [] });
    const next = await withUser(owner, (tx) => createSubmission(tx, { ...input, requestId: randomUUID(), mode: "artifact", trials: 1 }));
    await writeFile(file, "{}"); const judge = vi.fn(); await runNextSubmission(owner, { judge }); expect(judge).not.toHaveBeenCalled();
    expect(await withUser(owner, (tx) => getSubmission(tx, next.id))).toMatchObject({ status: "infra_failed" });
  });
  it("prevents quota oversubscription across independent submissions", async () => {
    const { owner, input } = await setup();
    for (let i = 0; i < 6; i++) await withUser(owner, (tx) => createSubmission(tx, { ...input, requestId: randomUUID() }));
    await expect(withUser(owner, (tx) => createSubmission(tx, { ...input, requestId: randomUUID() }))).rejects.toMatchObject({ status: 429 });
    const [{ n }] = await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE owner_id=${owner}`, owner); expect(n).toBe(30);
  });
});

/** A question with its own cases, and a judge that "runs" each input through `run`. */
async function ownCases(answerKey: Record<string, unknown>, judgeCases: { stdin: string; expected: string }[], run: (stdin: string, code: string) => { verdict: "OK" | "CE" | "RE"; stdout?: string; message?: string }) {
  const owner = await createUser();
  const q = await withUser(owner, (tx) => createQuestion(tx, owner, { ...QUESTION, type: "coding", answerKey: { language: "javascript", starter: "", ...answerKey }, judgeCases }));
  const seen: ExecuteRequest[] = [];
  setJudgeForTesting({ name: "test", available: true, run: async () => { throw new Error("judged on /run"); }, execute: async (r) => {
    seen.push(r);
    return { status: "executed", results: r.task.cases.map((c) => run(c.stdin, r.code)), source: "local" };
  } });
  const submit = async (input: Record<string, unknown>) => (await withUser(owner, (tx) => createSubmission(tx, { requestId: randomUUID(), questionId: q.id, ...input }))).id;
  const report = async (id: string) => publicReport((await withUser(owner, (tx) => getSubmission(tx, id)))!);
  return { owner, q, seen, submit, report };
}

describe("AI Coding on a question's own cases", () => {
  it("evaluates a function-style question with the harness, comparing returned values, and asks the model for functions only", async () => {
    vi.stubEnv("AI_CODING_MODEL", "fixed-test-model"); vi.stubEnv("AI_CODING_API_KEY", "not-a-real-key");
    const { owner, seen, submit, report } = await ownCases({ style: "function" }, [{ stdin: "add(1, 2)", expected: "3" }, { stdin: "add(2, 2)", expected: "4" }],
      (stdin) => ({ verdict: "OK", stdout: `\n${RESULT_MARK}${stdin.startsWith("add(1") ? "3" : "5"}\n` }));
    const generate = vi.fn().mockResolvedValue({ code: "function add(a, b) { return a + b; }", inputTokens: 1, outputTokens: 1 });
    const id = await submit({ mode: "prompt", content: "add two numbers", trials: 1 });
    await runNextSubmission(owner, { generate });
    expect(await report(id)).toMatchObject({ status: "completed", trials: [{ passed: 1, total: 2, verdict: "WA", outcome: "judged", source: "local" }] });
    expect(seen[0].code).toContain("function add(a, b)"); expect(seen[0].code).toContain("__zlMain");
    expect((await withUser(owner, (tx) => getSubmission(tx, id)))!.snapshot.style).toBe("function");
  });
  it("lets a custom checker decide, and refuses to go on once the checker changed", async () => {
    const checker = { language: "javascript", code: "checker-program" };
    const { owner, q, submit, report } = await ownCases({ comparison: "checker", checker }, [{ stdin: "5", expected: "2 3" }],
      (_stdin, code) => ({ verdict: "OK", stdout: code === "checker-program" ? "AC\n" : "1 4\n" }));
    const id = await submit({ mode: "artifact", content: "print 1 4", trials: 1 });
    await runNextSubmission(owner);
    expect(await report(id)).toMatchObject({ status: "completed", fullySolvedRate: 1, trials: [{ passed: 1, total: 1, verdict: "AC" }] });
    const next = await submit({ mode: "artifact", content: "print 1 4", trials: 1 });
    await withUser(owner, (tx) => tx`UPDATE questions SET answer_key=${tx.json({ language: "javascript", starter: "", comparison: "checker", checker: { ...checker, code: "another" } })} WHERE ${tx.owner()} AND id=${q.id}`);
    await runNextSubmission(owner);
    expect(await report(next)).toMatchObject({ status: "infra_failed", error: expect.stringContaining("测试用例版本已变更"), trials: [] });
  });
  it("keeps what the compiler said with a failed trial, and never the detail of a wrong answer", async () => {
    let verdict: "CE" | "OK" = "CE";
    const { owner, submit, report } = await ownCases({ language: "cpp" }, [{ stdin: "secret-input", expected: "secret-answer" }], () => (verdict === "CE" ? { verdict, message: "/work/main.cpp:1:13: error: 'foo' was not declared" } : { verdict, stdout: "no" }));
    const failed = await submit({ mode: "artifact", content: "int main(){foo();}", trials: 1 });
    await runNextSubmission(owner);
    expect((await report(failed)).trials[0]).toMatchObject({ verdict: "CE", passed: 0, message: "main.cpp:1:13: error: 'foo' was not declared" });
    verdict = "OK";
    const wrong = await submit({ mode: "artifact", content: "int main(){}", trials: 1 });
    await runNextSubmission(owner);
    const text = JSON.stringify(await report(wrong));
    expect(text).toContain('"verdict":"WA"'); expect(text).not.toContain("secret-");
  });
  it("finds out that no judge is configured before a model call is paid for", async () => {
    vi.stubEnv("AI_CODING_MODEL", "fixed-test-model"); vi.stubEnv("AI_CODING_API_KEY", "not-a-real-key"); vi.stubEnv("JUDGE_PROVIDER", "none"); vi.stubEnv("JUDGE_LOCAL_URL", "");
    const { owner, submit, report } = await ownCases({}, [{ stdin: "1", expected: "1" }], () => ({ verdict: "OK", stdout: "1" }));
    const id = await submit({ mode: "prompt", content: "echo", trials: 3 });
    setJudgeForTesting(null);
    const generate = vi.fn();
    await runNextSubmission(owner, { generate });
    expect(generate).not.toHaveBeenCalled();
    expect(await report(id)).toMatchObject({ status: "infra_failed", error: expect.stringContaining("没有配置判题服务") });
  });
  it("says why a question cannot be evaluated", async () => {
    const { submit } = await ownCases({ style: "sql", language: "sql" }, [{ stdin: "CREATE TABLE t(a);", expected: "" }], () => ({ verdict: "OK" }));
    await expect(submit({ mode: "artifact", content: "SELECT 1", trials: 1 })).rejects.toMatchObject({ status: 422, message: expect.stringContaining("SQL") });
  });
});
