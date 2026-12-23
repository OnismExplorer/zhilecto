import { describe, expect, it } from "vitest";
import { caseRows, findCases, parseNumbers, previewLine, putBack, repeatedRows } from "@/features/questions/case-list";
import { formatBytes } from "@/lib/coding-case-files";
import { EXECUTE_LIMITS, maxTimeouts, nextInputs } from "@/lib/coding-task";

const c = (stdin: string, expected = "x") => ({ stdin, expected });
const samples = [c("1 2\n", "3\n"), c("2 2\n", "4\n")];
const hidden = [c("5\nabc DEF\n", ""), c("1 2\n", "3\n"), c("", ""), c("100\n", "1\n")];
const rows = caseRows(samples, hidden);
const numbers = (list: { no: number }[]) => list.map((r) => r.no);

describe("a long list of test cases", () => {
  it("numbers samples first and finds by kind, missing output, repeated input, text and number", () => {
    expect(rows.map((r) => [r.no, r.kind, r.index])).toEqual([[1, "sample", 0], [2, "sample", 1], [3, "hidden", 0], [4, "hidden", 1], [5, "hidden", 2], [6, "hidden", 3]]);
    expect(numbers(findCases(rows, "sample", ""))).toEqual([1, 2]);
    // An empty input with an empty output is a case of its own, not one waiting for its output.
    expect(numbers(findCases(rows, "missing", ""))).toEqual([3]);
    expect(numbers([...repeatedRows(rows)])).toEqual([4]);
    expect(numbers(findCases(rows, "repeated", ""))).toEqual([4]);
    expect(numbers(findCases(rows, "all", " abc def "))).toEqual([3]);
    expect(numbers(findCases(rows, "hidden", "3"))).toEqual([4]);
    expect(numbers(findCases(rows, "all", "#2-4"))).toEqual([2, 3, 4]);
    expect(numbers(findCases(rows, "hidden", "#4~2"))).toEqual([3, 4]);
    expect(findCases(rows, "all", "nothing like it")).toEqual([]);
  });
  it("reads case numbers only after a #", () => {
    expect(parseNumbers("#12")).toEqual({ from: 12, to: 12 });
    expect(parseNumbers("＃100 - #200")).toEqual({ from: 100, to: 200 });
    for (const q of ["12", "#", "#a", "# 1 2", "1-2"]) expect(parseNumbers(q)).toBeNull();
  });
  it("shows the line that matches, from just before the match, and never a whole long line", () => {
    expect(previewLine("\n  \nfirst\nsecond\n")).toMatchObject({ line: "first", lines: 4 });
    expect(previewLine("first\nsecond\n", "SEC").line).toBe("second");
    expect(previewLine(`${"a".repeat(500)}needle${"b".repeat(500)}`, "needle").line).toMatch(/^…a{8}needleb+$/);
    expect(previewLine("9".repeat(60_000)).line).toHaveLength(160);
    expect(previewLine("1 2\n", "#1").line).toBe("1 2");
  });
  it("puts deleted cases back where they were, also after other edits", () => {
    const gone = [rows[2], rows[4], rows[5]];
    expect(putBack([hidden[1]], gone, "hidden")).toEqual(hidden);
    expect(putBack(samples, gone, "sample")).toEqual(samples);
    // Everything else was cleared meanwhile: they come back at the end.
    expect(putBack([], gone, "hidden")).toEqual([hidden[0], hidden[2], hidden[3]]);
  });
  it("says large sizes in MB", () => {
    expect([999, 1500, 64_000, 999_499, 999_500, 1_260_000, 4_000_000].map(formatBytes)).toEqual(["999 B", "1.5 KB", "64 KB", "999 KB", "1 MB", "1.3 MB", "4 MB"]);
  });
});

describe("inputs for the judge service", () => {
  it("sends as many as fit in one request, at least one", () => {
    const small = Array.from({ length: 500 }, (_, i) => `${i}`);
    expect(nextInputs(small)).toHaveLength(EXECUTE_LIMITS.cases);
    expect(nextInputs(small, 450)).toEqual(small.slice(450));
    const large = Array.from({ length: 20 }, () => "字".repeat(60_000));
    expect(nextInputs(large)).toHaveLength(3);
    expect(nextInputs(["字".repeat(400_000)])).toHaveLength(1);
  });
  it("gives up after two minutes of timeouts, never before the third", () => {
    expect(maxTimeouts(2000)).toBe(60);
    expect(maxTimeouts(10_000)).toBe(12);
    expect(maxTimeouts(600_000)).toBe(3);
  });
});
