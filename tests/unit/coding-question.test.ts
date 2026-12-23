import { describe, expect, it, vi } from "vitest";
import { codingScore, starterSource } from "@/lib/coding-task";
import { questionInput } from "@/lib/validation/schemas";
import { EMPTY_QUESTION, typeFieldsToPayload } from "@/features/questions/form-values";

describe("coding question authoring", () => {
  it("keeps markdown for preview and extracts executable starter code", () => {
    const md = "```java\npublic class Main {}\n```";
    const payload = typeFieldsToPayload({ ...EMPTY_QUESTION, type: "coding", codingStarter: md });
    expect(payload.answerKey).toMatchObject({ starter: "public class Main {}", starterMd: md, mode: "acm" });
    expect(starterSource("print(1)")).toBe("print(1)");
  });
  it("validates bounded limits, case count and data size without changing whitespace", () => {
    const q = { type: "coding", title: "两数之和", prompt: "读取两个数", answerKey: { language: "java", timeLimitMs: 1000, memoryLimitMb: 128, samples: [{ stdin: " 1 2\n", expected: "3\n" }] } };
    expect(questionInput.parse(q).answerKey).toMatchObject({ samples: [{ stdin: " 1 2\n", expected: "3\n" }] });
    expect(questionInput.safeParse({ ...q, answerKey: { ...q.answerKey, timeLimitMs: 0 } }).success).toBe(false);
    expect(questionInput.safeParse({ ...q, answerKey: { ...q.answerKey, memoryLimitMb: 501 } }).success).toBe(false);
    // With the one sample: 999 hidden cases fit, 1000 exceed the limit of 1000.
    expect(questionInput.safeParse({ ...q, judgeCases: Array.from({ length: 999 }, () => ({ stdin: "", expected: "" })) }).success).toBe(true);
    expect(questionInput.safeParse({ ...q, judgeCases: Array.from({ length: 1000 }, () => ({ stdin: "", expected: "" })) }).success).toBe(false);
    expect(questionInput.safeParse({ ...q, judgeCases: Array.from({ length: 66 }, () => ({ stdin: "x".repeat(60000), expected: "" })) }).success).toBe(true);
    expect(questionInput.safeParse({ ...q, judgeCases: Array.from({ length: 67 }, () => ({ stdin: "x".repeat(60000), expected: "" })) }).success).toBe(false);
  });
  it("distinguishes ACM all-or-nothing from OI partial credit", () => {
    expect(codingScore(1, 2, "acm")).toEqual({ correct: false, score: 0 });
    expect(codingScore(1, 2, "oi")).toEqual({ correct: false, score: 0.5 });
    expect(codingScore(2, 2, "acm")).toEqual({ correct: true, score: 1 });
  });
});

vi.mock("@/features/ai/model-settings", () => ({ resolveModelConfig: vi.fn() }));
describe("optional AI schema upgrade", () => {
  it("does not break question viewing when the AI table has not been migrated", async () => {
    const { resolveModelConfig } = await import("@/features/ai/model-settings");
    const { aiEnabled } = await import("@/features/ai/client");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      vi.mocked(resolveModelConfig).mockRejectedValueOnce(Object.assign(new Error("no such table: ai_model_settings"), { code: "ERR_SQLITE_ERROR" }));
      expect(await aiEnabled("owner")).toBe(false);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("npm run db:migrate"));
      vi.mocked(resolveModelConfig).mockRejectedValueOnce(new Error("database unavailable"));
      await expect(aiEnabled("owner")).rejects.toThrow("database unavailable");
    } finally { log.mockRestore(); }
  });
});
