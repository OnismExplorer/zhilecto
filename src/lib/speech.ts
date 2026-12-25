import { mathAsText } from "@/lib/math";
import { mathToText } from "@/lib/math-text";
import { defaultExplanation, optionLetter, shuffled, type AnswerKey, type ChoiceOption, type QuestionType } from "@/lib/question-types";

/** Text for the browser's speech synthesis: one short sentence with the language to read it in. */
export type Utterance = { text: string; lang: "zh-CN" | "en-US" };

/** Browsers cut long utterances off (Chrome after about 15 seconds), so none is longer than this. */
export const MAX_UTTERANCE = 120;
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
const SPOKEN = /[\p{L}\p{N}]/u;
/** Signs that voices skip or misread. */
const SIGNS: [RegExp, string][] = [
  [/≤|<=/g, "小于等于"],
  [/≥|>=/g, "大于等于"],
  [/≠|!==?/g, "不等于"],
  [/≈/g, "约等于"],
  [/\s*(?:→|⇒|=>|->)\s*/g, "，"],
];

/** A formula as it is said; one that needs to be seen is only announced. */
function spokenMath(tex: string, display: boolean): string {
  const text = mathToText(tex);
  const seen = display ? "\n这里有一个公式，请看屏幕。\n" : "（公式见屏幕）";
  if (!text || text.length > 40 || text.includes("\n")) return seen;
  const said = text
    .replace(/([\p{L}\p{N})])([²³])/gu, (_, a: string, p: string) => `${a}的${p === "²" ? "平方" : "立方"}`)
    .replace(/([\p{L}\p{N})])([⁰¹⁴-⁹⁻ⁿⁱ⁺⁰-⁹]+)/gu, (_, a: string, p: string) => `${a}的${p.normalize("NFKC").replace(/[−-]/g, "负")}次方`)
    .replace(/[₀-₎ₐ-ₜᵢᵣᵤᵥⱼ]+/g, (sub) => ` ${sub.normalize("NFKC")} `)
    .replace(/√/g, "根号")
    .replace(/×|·/g, "乘")
    .replace(/=/g, "等于")
    .replace(/(?<=[\p{L}\p{N})]) ?- ?/gu, "减")
    .replace(/∑/g, "求和 ")
    .replace(/∞/g, "无穷大")
    .replace(/∈/g, "属于");
  return display ? `\n${said}\n` : said;
}

/** Markdown as it is read aloud: code and pictures are announced, tables read row by row. */
function plainLines(md: string): string[] {
  const text = mathAsText(
    md.replace(/\r\n?/g, "\n").replace(/^([ \t]*)(`{3,}|~{3,})mermaid\b[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[^\n]*|$(?![\s\S]))/gm, "\n这里有一张图，请看屏幕。\n"),
    spokenMath,
  )
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[^\n]*|$(?![\s\S]))/gm, "\n这里有一段代码，请看屏幕。\n")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => (alt.trim() ? `图片：${alt.trim()}。` : "这里有一张图片。"))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[a-z][^>\n]*>/gi, "")
    .replace(/<?https?:\/\/[^\s)>\u3000-\u9fff，。；]+>?/g, "链接");
  return text.split("\n").flatMap((raw) => {
    let line = raw.trim();
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line) || /^([-*_]\s*){3,}$/.test(line)) return [];
    if (/^\|.*\|$/.test(line)) line = line.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean).join("，");
    line = line
      .replace(/^(?:>\s?)+/, "")
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*+]\s+(?:\[[ xX]\]\s+)?/, "")
      .replace(/^(\d+)[.)]\s+/, "$1，")
      .replace(/`+([^`]*)`+/g, "$1")
      .replace(/(\*\*|__)(?=\S)(.+?)\1/g, "$2")
      .replace(/~~(.+?)~~/g, "$1")
      .replace(/(^|[^\w*])[*_](\S(?:[^*_]*\S)?)[*_](?![\w*])/g, "$1$2")
      .replace(/\\([\\`*_{}[\]()#+\-.!|<>])/g, "$1")
      .replace(/_{2,}/g, "什么");
    // A line of code or English keeps its signs; in a Chinese sentence they are read out.
    if (CJK.test(line)) for (const [sign, word] of SIGNS) line = line.replace(sign, word);
    return line.trim() ? [line.trim()] : [];
  });
}

/** Cuts what is too long at a comma or space, or in the middle of a word when there is none. */
function cut(sentence: string): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > MAX_UTTERANCE) {
    const head = rest.slice(0, MAX_UTTERANCE);
    const at = Math.max(head.lastIndexOf("，"), head.lastIndexOf("、"), head.lastIndexOf(", "), head.lastIndexOf("："));
    const end = at > 20 ? at + 1 : head.lastIndexOf(" ") > 20 ? head.lastIndexOf(" ") + 1 : MAX_UTTERANCE;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  return rest ? [...parts, rest] : parts;
}

/** Markdown as short sentences. Each is read by a Chinese voice when it has any Chinese in it. */
export function utterances(md: string): Utterance[] {
  return plainLines(md)
    .flatMap((line) => line.split(/(?<=[。！？；!?;…])\s*|(?<=[a-z0-9)]\.)\s+(?=[A-Z])/))
    .map((s) => s.trim())
    .filter((s) => SPOKEN.test(s))
    .flatMap(cut)
    .map((text) => ({ text, lang: CJK.test(text) || !/[a-z]{2}/i.test(text) ? "zh-CN" : "en-US" }));
}

/** The order AnswerKeyView shows the items of an ordering question in while the answer is hidden. */
export const SHOWN_ORDER = "view";

type Question = { type: QuestionType; title?: string | null; prompt: string; options: ChoiceOption[] | null };

/**
 * A question as it is read aloud, with its options. The items of an ordering question are stored in
 * their right order: with a `seed` they are read in another one.
 */
export function questionSpeech(q: Question, seed?: string): Utterance[] {
  const options = q.options ?? [];
  const listed = q.type === "ordering" ? (seed ? shuffled(options, seed) : options).map((o) => o.md) : options.map((o, i) => `${optionLetter(i)}，${o.md}`);
  return [
    ...utterances(q.title?.trim() && !q.prompt.startsWith(q.title.trim()) ? `${q.title.trim()}\n${q.prompt}` : q.prompt),
    ...(q.type === "judge" ? utterances("这句话对吗？") : []),
    ...(q.type === "ordering" ? utterances("请把下面几项排好顺序。") : []),
    ...listed.flatMap(utterances),
  ];
}

/** The answer: the right choice first, then the key points, or (`full`, or without key points) the whole explanation. */
export function answerSpeech(q: Question & { answerKey: AnswerKey | null; keyPointsMd: string; answerMd: string }, full = false): Utterance[] {
  const right = q.type === "essay" || q.type === "coding" || q.type === "design" ? "" : defaultExplanation(q.type, q.options, q.answerKey);
  const points = q.keyPointsMd.trim();
  const body = [points, full || !points ? q.answerMd.trim() : ""].filter((t) => t && t !== right).join("\n\n");
  return [right, body].filter(Boolean).flatMap(utterances);
}
