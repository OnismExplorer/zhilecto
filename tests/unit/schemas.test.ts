import { describe, expect, it } from "vitest";
import { knowledgeInput, questionInput } from "@/lib/validation/schemas";

describe("input schemas", () => {
  it("normalizes omitted optional fields to null, like explicit empty strings", () => {
    const q = questionInput.parse({ prompt: "题", answerMd: "答" });
    expect(q).toMatchObject({ externalId: null, sourceUrl: null, sourceNote: null, tags: [], topic: "", difficulty: "medium" });
    expect(questionInput.parse({ prompt: "题", answerMd: "答", externalId: "", sourceUrl: "" })).toMatchObject({ externalId: null, sourceUrl: null });
    expect(knowledgeInput.parse({ title: "T", bodyMd: "B" })).toMatchObject({ sourceUrl: null, sourceNote: null });
  });
});
