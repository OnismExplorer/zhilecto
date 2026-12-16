import { describe, expect, it } from "vitest";
import { defaultExplanation, gradeResponse, keepsOptionOrder, normalizeBlank, shuffled, suggestedRating, validateTypeData } from "@/lib/question-types";

const opts = [
  { id: "a", md: "`let`" },
  { id: "b", md: "`const`" },
  { id: "c", md: "`var`" },
];

describe("question type validation", () => {
  it("requires at least two options and a correct option that exists", () => {
    expect(validateTypeData("single", [opts[0]], { correct: "a" })).toMatchObject({ ok: false, errors: { options: expect.any(String) } });
    expect(validateTypeData("single", opts, { correct: "z" })).toMatchObject({ ok: false, errors: { answerKey: "正确选项不在选项中" } });
    expect(validateTypeData("multiple", opts, { correct: ["a", "a", "b"] })).toMatchObject({ ok: true, answerKey: { correct: ["a", "b"] } });
    expect(validateTypeData("blank", null, { blanks: [] })).toMatchObject({ ok: false });
    expect(validateTypeData("blank", null, { blanks: [["TCP"]] })).toMatchObject({ ok: true, answerKey: { ordered: true, caseSensitive: false } });
    expect(validateTypeData("essay", "x", "y")).toEqual({ ok: true, options: null, answerKey: null });
  });

  it("generates an explanation from the key when none is written", () => {
    expect(defaultExplanation("multiple", opts, { correct: ["c", "a"] })).toBe("正确答案：A、C");
    expect(defaultExplanation("judge", null, { correct: false })).toBe("正确答案：错误");
    expect(defaultExplanation("blank", null, { blanks: [["三", "3"], ["握手"]], ordered: true, caseSensitive: false })).toBe("参考答案：（1）三 / 3；（2）握手");
  });
});

describe("grading", () => {
  it("single, judge and empty answers", () => {
    expect(gradeResponse("single", { correct: "b" }, { kind: "single", choice: "b" })).toEqual({ correct: true, score: 1 });
    expect(gradeResponse("single", { correct: "b" }, { kind: "single", choice: null })).toEqual({ correct: false, score: 0 });
    expect(gradeResponse("judge", { correct: false }, { kind: "judge", value: false })).toEqual({ correct: true, score: 1 });
    expect(gradeResponse("essay", null, { kind: "text", text: "x" })).toEqual({ correct: null, score: null });
  });

  it("multiple choice is all-or-nothing, with partial credit only without wrong picks", () => {
    const key = { correct: ["a", "c"] };
    expect(gradeResponse("multiple", key, { kind: "multiple", choices: ["c", "a"] })).toEqual({ correct: true, score: 1 });
    expect(gradeResponse("multiple", key, { kind: "multiple", choices: ["a"] })).toEqual({ correct: false, score: 0.5 });
    expect(gradeResponse("multiple", key, { kind: "multiple", choices: ["a", "b"] })).toEqual({ correct: false, score: 0 });
  });

  it("blanks: lenient normalization, ordered and order-independent matching", () => {
    expect(normalizeBlank("  ＴＣＰ　 协议。 ")).toBe("tcp 协议");
    const ordered = { blanks: [["SYN"], ["ACK"]], ordered: true, caseSensitive: false };
    expect(gradeResponse("blank", ordered, { kind: "blank", blanks: ["syn", "ack"] })).toEqual({ correct: true, score: 1 });
    expect(gradeResponse("blank", ordered, { kind: "blank", blanks: ["ack", "syn"] })).toEqual({ correct: false, score: 0 });
    const free = { ...ordered, ordered: false };
    expect(gradeResponse("blank", free, { kind: "blank", blanks: ["ACK", "SYN"] })).toEqual({ correct: true, score: 1 });
    // Each answer fills one blank: two identical answers do not satisfy two different blanks.
    const overlap = { blanks: [["b"], ["a"]], ordered: false, caseSensitive: false };
    expect(gradeResponse("blank", overlap, { kind: "blank", blanks: ["a", "a"] })).toEqual({ correct: false, score: 0.5 });
    expect(gradeResponse("blank", overlap, { kind: "blank", blanks: ["a", "b"] })).toEqual({ correct: true, score: 1 });
    // Matching, not greedy: "a" must go to the second blank so "b" can fill the first.
    const flexible = { blanks: [["a", "b"], ["a"]], ordered: false, caseSensitive: false };
    expect(gradeResponse("blank", flexible, { kind: "blank", blanks: ["a", "b"] })).toEqual({ correct: true, score: 1 });
    expect(gradeResponse("blank", { ...ordered, caseSensitive: true }, { kind: "blank", blanks: ["syn", "ACK"] }).score).toBe(0.5);
  });

  it("suggests a rating and shuffles deterministically per seed", () => {
    expect(suggestedRating({ correct: true, score: 1 })).toBe("good");
    expect(suggestedRating({ correct: false, score: 0.5 })).toBe("hard");
    expect(suggestedRating({ correct: false, score: 0 })).toBe("again");
    expect(suggestedRating({ correct: null, score: null })).toBeNull();
    const items = ["a", "b", "c", "d", "e", "f"];
    expect(shuffled(items, "s1")).toEqual(shuffled(items, "s1"));
    expect(shuffled(items, "s1").sort()).toEqual(items);
    const orders = new Set(["s1", "s2", "s3", "s4", "s5"].map((s) => shuffled(items, s).join("")));
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe("option order", () => {
  const opts = (...md: string[]) => md.map((m, i) => ({ id: String(i), md: m }));
  it("keeps the authored order when asked, or when options refer to each other", () => {
    expect(keepsOptionOrder(opts("200", "304", "404"), { correct: "1" })).toBe(false);
    expect(keepsOptionOrder(opts("200", "304", "404"), { correct: "1", fixedOrder: true })).toBe(true);
    for (const md of ["以上都对", "以上皆非", "A 和 B", "A、C", "All of the above", "none of the above", "全部正确"]) {
      expect(keepsOptionOrder(opts("x", "y", md), { correct: "0" })).toBe(true);
    }
    // The flag survives validation; other answer keys are untouched.
    const v = validateTypeData("single", opts("a", "b"), { correct: "0", fixedOrder: true });
    expect(v.ok && v.answerKey).toEqual({ correct: "0", fixedOrder: true });
  });
});

describe("mdToPlain", () => {
  it("strips Markdown for one-line previews", async () => {
    const { mdToPlain } = await import("@/lib/plain-text");
    expect(mdToPlain("下面的输出？\n\n```js\nconsole.log(1);\n```")).toBe("下面的输出？ console.log(1);");
    expect(mdToPlain("以下哪些属于**微任务**？用 `queueMicrotask` [文档](https://x.y)")).toBe("以下哪些属于微任务？用 queueMicrotask 文档");
    expect(mdToPlain("a".repeat(10), 5)).toBe("aaaa…");
    // Blanks stay visible.
    expect(mdToPlain("由 ___ 与 ___ 控制，**重点**")).toBe("由 ___ 与 ___ 控制，重点");
    expect(mdToPlain("事件循环每执行完一个 ___，就会清空 ___ 队列。")).toBe("事件循环每执行完一个 ___，就会清空 ___ 队列。");
  });
});
