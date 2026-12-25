import { describe, expect, it } from "vitest";
import { mathAsText, prepareMath } from "@/lib/math";
import { mdToPlain } from "@/lib/plain-text";
import { utterances } from "@/lib/speech";

const src = (md: string) => prepareMath(md).source;

describe("formulas in Markdown", () => {
  it("money, shell variables and lone dollars are not formulas", () => {
    for (const md of ["一共 $5，找回 $3 元", "花了 $20 到 $30", "`$HOME/bin` 和 $PATH 以及 $USER", "价格 $5 and $6", "```sh\necho $A $B\n```", "它是 $ 不是 $ 公式"]) {
      expect(prepareMath(md)).toEqual({ source: md, math: false });
    }
  });
  it("inline and display formulas in every notation", () => {
    expect(src("当 $1 \\le n$ 时")).toBe("当 $1 \\le n$ 时");
    expect(src("当 \\(x^2\\) 时")).toBe("当 $x^2$ 时");
    expect(src("a\n\n$$ x = 1 $$\n\nb")).toBe("a\n\n$$\nx = 1\n$$\n\nb");
    expect(src("\\[\nx\n= 1\n\\]")).toBe("$$\nx\n= 1\n$$");
    expect(src("- 如下\n  $$\n  a+b\n  $$")).toBe("- 如下\n  $$\n  a+b\n  $$");
    expect(src("行内 $$a+b$$ 结束")).toBe("行内 $$a+b$$ 结束");
    expect(src("$x_{\\text{最大}}$")).toBe("$x_{\\text{最大}}$");
  });
  it("money next to a formula is escaped, code is left alone", () => {
    expect(src("花 $5，而 $x+1$，`$y$`\n\n```\n$z$\n```")).toBe("花 \\$5，而 $x+1$，`$y$`\n\n```\n$z$\n```");
  });
  it("a bar in a table's formula does not end the cell; regexes and links stay", () => {
    expect(src("| a | b |\n| --- | --- |\n| $|x|$ | 1 |")).toContain("| $\\vert x\\vert $ | 1 |");
    expect(prepareMath("转义 \\(注意\\) 和 [a\\](b)").math).toBe(false);
  });
  it("as plain text in lists", () => {
    expect(mathAsText("复杂度 $O(n^2)$，$\\overline{x}$")).toBe("复杂度 O(n²)，\\overline{x}");
    expect(mdToPlain("若 $1 \\le n \\le 10^5$，求和")).toBe("若 1 ≤ n ≤ 10⁵，求和");
  });
  it("read aloud when short, announced when not", () => {
    const say = (md: string) => utterances(md).map((u) => u.text).join("|");
    expect(say("复杂度是 $O(n^2)$ 吗？")).toBe("复杂度是 O(n的平方) 吗？");
    expect(say("$$\\overline{x}$$")).toBe("这里有一个公式，请看屏幕。");
    expect(say("看图\n\n```mermaid\nflowchart LR\nA-->B\n```")).toBe("看图|这里有一张图，请看屏幕。");
  });
});
