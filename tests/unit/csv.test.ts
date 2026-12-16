import { describe, expect, it } from "vitest";
import { escapeCell, parseQuestionCsv, toCsv, unescapeCell } from "@/features/import-export/csv";

const HEADER = "external_id,prompt,key_points_md,answer_md,topic,tags,difficulty,source_url,source_note";

describe("CSV question import", () => {
  it("parses the template row", () => {
    const res = parseQuestionCsv(`${HEADER}\nhttp-cache-001,强缓存与协商缓存有什么区别？,是否向服务器验证,这里填写完整答案,计算机网络,HTTP|浏览器,medium,,个人整理\n`);
    expect(res.fatal).toBeUndefined();
    expect(res.errors).toEqual([]);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toMatchObject({
      line: 2,
      externalId: "http-cache-001",
      topic: "计算机网络",
      tags: ["HTTP", "浏览器"],
      difficulty: "medium",
      sourceUrl: null,
      sourceNote: "个人整理",
    });
  });

  it("accepts a UTF-8 BOM, quoted commas and multi-line fields, and reports physical line numbers", () => {
    const csv =
      "﻿prompt,answer_md,difficulty\r\n" +
      '"第一题，含逗号","多行\r\n答案\r\n第三行",easy\r\n' +
      '"第二题","答案 ""引号""",\r\n' +
      "第三题,,hard\r\n";
    const res = parseQuestionCsv(csv);
    expect(res.fatal).toBeUndefined();
    expect(res.rows.map((r) => r.line)).toEqual([2, 5]);
    expect(res.rows[0].prompt).toBe("第一题，含逗号");
    expect(res.rows[0].answerMd).toBe("多行\n答案\n第三行");
    expect(res.rows[1].answerMd).toBe('答案 "引号"');
    expect(res.rows[1].difficulty).toBe("medium"); // default when empty
    expect(res.errors).toEqual([{ line: 6, column: "answer_md", message: "参考答案不能为空" }]);
  });

  it("rejects invalid enum values with the line number", () => {
    const res = parseQuestionCsv("prompt,answer_md,difficulty\nQ1,A1,super-hard\n");
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toMatchObject({ line: 2, column: "difficulty" });
    expect(res.errors[0].message).toContain("super-hard");
  });

  it("is fatal when a required column is missing", () => {
    expect(parseQuestionCsv("answer_md,topic\nA,网络\n").fatal).toContain("prompt");
    // answer_md is optional as a column: objective rows explain themselves, open ones still need it.
    const res = parseQuestionCsv("prompt,type,answer\nQ1,judge,对\nQ2,essay,\n");
    expect(res.fatal).toBeUndefined();
    expect(res.rows.map((r) => [r.type, r.answerMd])).toEqual([["judge", "正确答案：正确"]]);
    expect(res.errors.map((e) => [e.line, e.column])).toEqual([[3, "answer_md"]]);
  });

  it("reads question types from the template columns", () => {
    const res = parseQuestionCsv(
      "prompt,type,option_a,option_b,option_c,answer,blank_ordered\nQ1,多选,`a`,b,c,A、C,\nQ2,填空,,,,x|X||y,否\nQ3,单选,a,b,,AB,\nQ4,判断,,,,maybe,\nQ5,unknown,,,,,\n",
    );
    expect(res.rows.map((r) => [r.type, r.options?.length ?? 0, r.answerKey])).toEqual([
      ["multiple", 3, { correct: ["a", "c"] }],
      ["blank", 0, { blanks: [["x", "X"], ["y"]], ordered: false, caseSensitive: false }],
    ]);
    expect(res.errors.map((e) => [e.line, e.column])).toEqual([
      [4, "answer"],
      [5, "answer"],
      [6, "type"],
    ]);
  });

  it("flags duplicates inside the file", () => {
    const res = parseQuestionCsv("external_id,prompt,answer_md\nx1,Q1,A\nx1,Q2,A\n,Q1 ,A\n");
    expect(res.rows).toHaveLength(1);
    expect(res.errors.map((e) => [e.line, e.column])).toEqual([
      [3, "external_id"],
      [4, "prompt"],
    ]);
  });

  it("enforces tag limits and URL protocol", () => {
    const tags = Array.from({ length: 11 }, (_, i) => `t${i}`).join("|");
    const res = parseQuestionCsv(`prompt,answer_md,tags,source_url\nQ1,A,${tags},\nQ2,A,,javascript:alert(1)\n`);
    expect(res.errors.map((e) => [e.line, e.column])).toEqual([
      [2, "tags"],
      [3, "source_url"],
    ]);
  });

  it("limits the row count", () => {
    const body = Array.from({ length: 1001 }, (_, i) => `Q${i},A`).join("\n");
    expect(parseQuestionCsv(`prompt,answer_md\n${body}`).fatal).toContain("1000");
  });

  it("warns about unknown columns but still imports", () => {
    const res = parseQuestionCsv("prompt,answer_md,personal_answer_md\nQ,A,mine\n");
    expect(res.rows).toHaveLength(1);
    expect(res.warnings[0]).toContain("personal_answer_md");
  });

  it("escapes formula-like cells on export and round-trips them on import", () => {
    expect(escapeCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(escapeCell("- 列表项")).toBe("'- 列表项");
    expect(escapeCell("普通")).toBe("普通");
    expect(unescapeCell("'=SUM(A1)")).toBe("=SUM(A1)");
    const csv = toCsv(["prompt", "answer_md"], [["=1+1 是什么？", "- 第一点\n- 第二点"]]);
    const res = parseQuestionCsv(csv);
    expect(res.rows[0].prompt).toBe("=1+1 是什么？");
    expect(res.rows[0].answerMd).toBe("- 第一点\n- 第二点");
  });
});
