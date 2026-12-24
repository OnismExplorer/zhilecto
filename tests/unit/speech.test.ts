import { describe, expect, it } from "vitest";
import { answerSpeech, MAX_UTTERANCE, questionSpeech, utterances } from "@/lib/speech";

const said = (md: string) => utterances(md).map((u) => u.text);

describe("text for reading aloud", () => {
  it("reads sentences without Markdown marks, and announces code and pictures", () => {
    expect(said("## 闭包\n\n**函数**和它的`词法环境`。_可以_访问外层变量！\n\n```js\nlet a = 1;\nconst s = '。';\n```\n\n![原型链](/x.png) 见 [MDN](https://mdn.dev/a) 或 https://a.b/c?d=1 。")).toEqual([
      "闭包", "函数和它的词法环境。", "可以访问外层变量！", "这里有一段代码，请看屏幕。", "图片：原型链。", "见 MDN 或 链接 。",
    ]);
    expect(said("```\nunclosed code\nmore")).toEqual(["这里有一段代码，请看屏幕。"]);
  });

  it("reads lists, tables, blanks and signs", () => {
    expect(said("1. 握手\n2) 挥手\n- [ ] 待办\n> 引用\n\n---\n\n| 状态 | 含义 |\n| --- | :-: |\n| 404 | 没找到 |")).toEqual(["1，握手", "2，挥手", "待办", "引用", "状态，含义", "404，没找到"]);
    expect(said("HTTP 默认端口是 ____。")).toEqual(["HTTP 默认端口是 什么。"]);
    expect(said("n ≤ 5 时成立，A -> B")).toEqual(["n 小于等于 5 时成立，A，B"]);
    expect(said("snake_case_name 与 a * b * c 不变")).toEqual(["snake_case_name 与 a * b * c 不变"]);
  });

  it("chooses the voice by sentence, and keeps every piece short", () => {
    expect(utterances("什么是 event loop？\nThe call stack is empty. Then the queue runs.\n42")).toEqual([
      { text: "什么是 event loop？", lang: "zh-CN" }, { text: "The call stack is empty.", lang: "en-US" }, { text: "Then the queue runs.", lang: "en-US" }, { text: "42", lang: "zh-CN" },
    ]);
    for (const long of ["很长的一句话，".repeat(60), "没有标点的长句".repeat(50), "many words ".repeat(80)]) {
      const parts = said(long);
      expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(MAX_UTTERANCE);
      expect(parts.join("").replace(/\s/g, "")).toBe(long.replace(/\s/g, ""));
    }
    expect(said("——\n\n***\n")).toEqual([]);
  });

  it("reads a question with its options, and the answer: the choice, then the key points or everything", () => {
    const q = { type: "single" as const, title: "", prompt: "哪个是 LIFO？", options: [{ id: "a", md: "队列" }, { id: "b", md: "**栈**" }], answerKey: { correct: "b" }, keyPointsMd: "- 后进先出", answerMd: "栈后进先出。队列先进先出。" };
    expect(questionSpeech(q).map((u) => u.text)).toEqual(["哪个是 LIFO？", "A，队列", "B，栈"]);
    expect(answerSpeech(q).map((u) => u.text)).toEqual(["正确答案：B", "后进先出"]);
    expect(answerSpeech(q, true).map((u) => u.text)).toEqual(["正确答案：B", "后进先出", "栈后进先出。", "队列先进先出。"]);
    // An explanation filled in from the key is not read twice.
    expect(answerSpeech({ ...q, keyPointsMd: "", answerMd: "正确答案：B" }).map((u) => u.text)).toEqual(["正确答案：B"]);
    expect(questionSpeech({ type: "judge", title: "数据结构", prompt: "栈先进先出。", options: null }).map((u) => u.text)).toEqual(["数据结构", "栈先进先出。", "这句话对吗？"]);
    // The title that only repeats the question is left out; items to sort are not read in the right order.
    expect(questionSpeech({ type: "essay", title: "什么是栈", prompt: "什么是栈？", options: null })).toHaveLength(1);
    const steps = { type: "ordering" as const, prompt: "排序", options: ["一", "二", "三", "四"].map((md) => ({ id: md, md })) };
    expect(questionSpeech(steps, "x").map((u) => u.text).slice(2)).not.toEqual(["一", "二", "三", "四"]);
    expect(questionSpeech(steps, "x").map((u) => u.text).slice(2).sort()).toEqual(["一", "三", "二", "四"].sort());
    expect(answerSpeech({ type: "essay", prompt: "", options: null, answerKey: null, keyPointsMd: "", answerMd: "答案" })).toEqual([{ text: "答案", lang: "zh-CN" }]);
  });
});
