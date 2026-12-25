import { describe, expect, it } from "vitest";
import { blankRuns, buildCloze, clozeKey, matchKey, sentenceAround, tokenize, type Piece } from "@/lib/cloze";

const text = (s: string): Piece => ({ kind: "text", text: s });
const T = (s: string) => tokenize([text(s)]);

describe("划线出题", () => {
  it("keeps names with signs as one word", () => {
    const list = T("用 TCP/IP 和 C++ 写，见 Set-Cookie 与 3.14。").filter((t) => t.word).map((t) => t.text);
    expect(list).toEqual(expect.arrayContaining(["TCP/IP", "C++", "Set-Cookie", "3.14"]));
  });
  it("blanks the picked word inside its own sentence", () => {
    const { tokens, hidden } = sentenceAround(T("先看这里。事件循环每执行完一个"), T("宏任务"), T("，就会清空微任务队列。下一句不要。"));
    expect(buildCloze(tokens, hidden)).toEqual({
      prompt: "事件循环每执行完一个 ___ ，就会清空微任务队列。",
      blanks: [["宏任务"]],
      full: "事件循环每执行完一个宏任务，就会清空微任务队列。",
    });
  });
  it("blanks nothing when a whole sentence or more was picked", () => {
    expect(sentenceAround(T("前一句。"), T("挥手要四次。"), T("后一句。"))).toMatchObject({ hidden: [] });
    expect(sentenceAround(T("前一句。"), T("挥手要四次。"), T("后一句。")).tokens.map((t) => t.text).join("")).toBe("挥手要四次。");
    expect(sentenceAround([], T("一句。两句"), T("完。")).hidden).toEqual([]);
    expect(sentenceAround([], [], []).tokens).toEqual([]);
  });
  it("words next to each other are one blank, also across a space", () => {
    const t = T("the event loop runs");
    const pick = t.flatMap((x, i) => (["event", "loop"].includes(x.text) ? [i] : []));
    expect(blankRuns(t, pick)).toHaveLength(1);
    expect(buildCloze(t, pick)).toMatchObject({ prompt: "the ___ runs", blanks: [["event loop"]] });
  });
  it("code and formulas stay what they are, signs are escaped", () => {
    const t = tokenize([text("调用 "), { kind: "code", text: "a|b" }, text(" 是 "), { kind: "math", text: "O(n^2)" }, text("，*不是* a_b")]);
    expect(buildCloze(t, []).prompt).toBe("调用 `a|b` 是 $O(n^2)$，\\*不是\\* a\\_b");
    const math = t.findIndex((x) => x.kind === "math");
    expect(buildCloze(t, [math]).blanks).toEqual([["O(n²)", "O(n^2)"]]);
    expect(buildCloze(T("1. 第一步"), []).prompt).toBe("1\\. 第一步");
  });
  it("finds the sentence of a question again", () => {
    expect(clozeKey("每执行完一个 ___ ，清空 ___ 。", [["宏任务"], ["微任务"]])).toBe(matchKey("每执行完一个宏任务，清空**微任务**。"));
    expect(clozeKey("没有空", [["a"]])).toBe("");
  });
});
