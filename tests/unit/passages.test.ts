import { describe, expect, it } from "vitest";
import { askedAbout, citations, passageKey, rankPassages, splitPassages } from "@/lib/passages";
import { searchPlan } from "@/lib/search";

describe("问资料", () => {
  it("what a question is about", () => {
    expect(askedAbout("我笔记里怎么讲 TCP 挥手的？")).toBe("TCP 挥手");
    expect(askedAbout("帮我总结一下我记过的 Redis 持久化相关内容")).toBe("Redis 持久化");
    expect(askedAbout("笔记")).toBe("笔记");
    expect(askedAbout("线程池有哪些拒绝策略")).toBe("线程池 拒绝策略");
    expect(askedAbout("那它的目的是什么？")).toBe("目的");
  });
  it("passages follow headings, keep code whole and cut long sections", () => {
    const md = `开头\n\n## 三次握手\n\nSYN\n\n\`\`\`sh\n# 不是标题\n\`\`\`\n\n## 四次挥手\n\n${"很长的一段。".repeat(100)}\n\n${"第二段。".repeat(120)}`;
    const parts = splitPassages(md);
    expect(parts.map((p) => p.heading)).toEqual(["", "三次握手", "四次挥手", "四次挥手"]);
    expect(parts[1].text).toContain("# 不是标题");
    expect(splitPassages("字".repeat(5000)).every((p) => p.text.length <= 1800)).toBe(true);
    expect(splitPassages("")).toEqual([]);
  });
  it("ranks what is about the asked words first, few from one document", () => {
    const at = (doc: string, title: string, heading: string, text: string) => ({ doc, title, heading, text });
    const all = [
      at("a", "TCP 笔记", "三次握手", "SYN 与 ACK"),
      at("a", "TCP 笔记", "四次挥手", "FIN 之后进入 TIME_WAIT，挥手需要四次"),
      at("b", "HTTP", "缓存", "强缓存与协商缓存，底层是 TCP"),
      at("c", "菜谱", "", "红烧肉"),
      ...Array.from({ length: 5 }, (_, i) => at("d", "杂记", "", `TCP ${i}`)),
    ];
    const got = rankPassages(all, searchPlan("TCP 挥手").groups, { limit: 6, perDoc: 2, chars: 5000 });
    expect(got[0].heading).toBe("四次挥手");
    expect(got.some((p) => p.doc === "c")).toBe(false);
    expect(got.filter((p) => p.doc === "d").length).toBeLessThanOrEqual(2);
    expect(rankPassages(all, searchPlan("量子力学").groups, { limit: 6, perDoc: 2, chars: 5000 })).toEqual([]);
  });
  it("citations are numbered as they appear, not in code or formulas, and unknown ones go", () => {
    const r = citations("甲 [3]，乙[1, 3]。`a[1]` $x[2]$ 丙【2】[9] [链接](https://a.b)", 3, (n) => `<${n}>`);
    expect(r).toEqual({ md: "甲<1>，乙<2><1>。`a[1]` $x[2]$ 丙<3> [链接](https://a.b)", order: [3, 1, 2] });
  });
  it("finds a passage by its first words", () => {
    expect(passageKey("```js\nfoo()\n```\n\n- **主动关闭** 的一方，最后进入 `TIME_WAIT`")).toBe("主动关闭的一方最后进入timewait");
    expect(passageKey("| a | b |\n| --- | --- |\n| 状态与含义 | x |")).toBe("状态与含义");
    expect(passageKey("$$\nx\n$$")).toBe("");
  });
});
