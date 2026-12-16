import { describe, expect, it } from "vitest";
import { submissionInput, summarize, type Trial } from "@/features/ai-coding/schemas";
import { taskHash } from "../../services/judge/task-hash";
import { catalogSchema } from "../../services/judge/contracts";

describe("AI Coding metrics and version binding", () => {
  it("distinguishes 94% test pass rate from 60% complete-task success", () => {
    const trials: Trial[] = [10, 10, 9, 8, 10].map((passed, index) => ({ index, passed, total: 10, code: "x", outcome: "judged", inputTokens: 20, outputTokens: 30 }));
    expect(summarize(trials, 5)).toMatchObject({ fullySolvedRate: 0.6, inputTokens: 100, outputTokens: 150 });
    expect(summarize(trials, 5).meanCasePassRate).toBeCloseTo(0.94);
    expect(summarize([], 5)).toMatchObject({ meanCasePassRate: null, fullySolvedRate: null, validTrials: 0 });
  });
  it("does not accept client grades or multiple artifact trials", () => {
    const input = { requestId: crypto.randomUUID(), questionId: crypto.randomUUID(), mode: "artifact", content: "print(1)", trials: 1 };
    expect(submissionInput.safeParse(input).success).toBe(true);
    expect(submissionInput.safeParse({ ...input, trials: 3 }).success).toBe(false);
    expect(submissionInput.safeParse({ ...input, score: 1 }).success).toBe(false);
    expect(submissionInput.safeParse({ ...input, mode: "prompt", content: "a".repeat(12001) }).success).toBe(false);
  });
  it("hashes test content and limits, independently of language-map key order", () => {
    const { sum } = catalogSchema.parse({ sum: { languages: { java: 62, python: 71 }, cases: [{ stdin: "1 2", expected: "3" }] } });
    expect(taskHash(sum)).toBe(taskHash({ ...sum, languages: { python: 71, java: 62 } }));
    expect(taskHash(sum)).not.toBe(taskHash({ ...sum, cases: [{ stdin: "1 2", expected: "4" }] }));
  });
});
