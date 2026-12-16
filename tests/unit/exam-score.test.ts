import { describe, expect, it } from "vitest";
import { examConfigSchema, weightedScore } from "@/features/exams/schemas";

describe("weighted exam score", () => {
  it("weights by type points and leaves unrated open answers out", () => {
    const config = examConfigSchema.parse({ points: { single: 2, essay: 10 } });
    const s = weightedScore(config, [
      { type: "single", score: 1 },
      { type: "single", score: 0 },
      { type: "multiple", score: 0.5 },
      { type: "essay", score: null },
    ]);
    expect(s).toMatchObject({ got: 2.5, max: 5, pending: 10 });
    expect(s.ratio).toBeCloseTo(0.5);
    expect(weightedScore(examConfigSchema.parse({}), []).ratio).toBeNull();
    expect(() => examConfigSchema.parse({ points: { single: 0 } })).toThrow();
  });
});
