import { describe, expect, it } from "vitest";
import { diffLines, diffSeq } from "@/lib/text-diff";

const show = (before: string, after: string) =>
  diffLines(before, after).map((l) => (l.type === "same" ? `  ${l.text}` : `${l.type === "del" ? "-" : "+"} ${l.segments.map((s) => (s.type === "same" ? s.text : `[${s.text}]`)).join("")}`));

describe("text diff", () => {
  it("finds the shortest edit between sequences", () => {
    expect(diffSeq([..."abcde"], [..."abxde"]).map((o) => `${o.type}:${o.items.join("")}`)).toEqual(["same:ab", "del:c", "add:x", "same:de"]);
    expect(diffSeq([], [1, 2])).toEqual([{ type: "add", items: [1, 2] }]);
    expect(diffSeq([1, 2], [1, 2])).toEqual([{ type: "same", items: [1, 2] }]);
  });

  it("shows kept, removed and added lines, and the characters changed inside an edited line", () => {
    expect(show("第一行\n闭包会捕获变量\n第三行", "第一行\n闭包会捕获外部变量\n第三行\n第四行")).toEqual([
      "  第一行",
      "- 闭包会捕获变量",
      "+ 闭包会捕获[外部]变量",
      "  第三行",
      "+ [第四行]",
    ]);
    expect(show("a\nb", "a")).toEqual(["  a", "- [b]"]);
    expect(show("same", "same")).toEqual(["  same"]);
  });

  it("stays correct (only coarser) past its size budget", () => {
    const a = Array.from({ length: 2500 }, (_, i) => `x${i}`).join("\n");
    const b = Array.from({ length: 2500 }, (_, i) => `y${i}`).join("\n");
    const lines = diffLines(a, b);
    expect(lines.filter((l) => l.type === "del")).toHaveLength(2500);
    expect(lines.filter((l) => l.type === "add")).toHaveLength(2500);
  });
});
