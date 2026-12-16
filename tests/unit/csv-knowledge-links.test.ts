import { describe, expect, it } from "vitest";
import { parseQuestionCsv, toCsv } from "@/features/import-export/csv";

describe("question CSV knowledge_titles", () => {
  it("accepts exact titles, de-duplicates and preserves full-width separators inside titles", () => {
    const result = parseQuestionCsv(toCsv(["prompt", "answer_md", "knowledge_titles"], [
      ["解释值传递", "Java 复制引用值。", "Java｜方法、重载、递归与值传递|Java｜方法、重载、递归与值传递"],
    ]));
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.rows[0].knowledgeTitles).toEqual(["Java｜方法、重载、递归与值传递"]);
  });

  it("keeps old files compatible and rejects overlong titles", () => {
    expect(parseQuestionCsv("prompt,answer_md\n问题,答案").rows[0].knowledgeTitles).toBeUndefined();
    const result = parseQuestionCsv(toCsv(["prompt", "answer_md", "knowledge_titles"], [["问题", "答案", "长".repeat(201)]]));
    expect(result.errors[0].column).toBe("knowledge_titles");
  });
});
