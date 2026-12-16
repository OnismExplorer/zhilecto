import { BUILTIN_TERMS, CATEGORIES, isCategory, type Category, type ModerationAction, type Term } from "./lexicon";

/**
 * 内容审核（纯函数，服务端和测试共用）。
 *
 * 1. 统一写法：NFKC（全角转半角、兼容字符）、转小写，去掉零宽字符；匹配中文词时忽略夹在字之间的
 *    空格、符号和表情（「微 信」「约-炮」照样命中）。英文词按整词匹配，不会命中单词的一部分。
 * 2. 词库：内置（./lexicon）加管理员维护的词，各自带处理方式：拦截、打码或先审后发。
 * 3. 规则：手机号、QQ、微信号、邮箱（正文里）和白名单以外的链接，一律拦截。
 *
 * 结果：block（不允许提交，告诉作者哪一类）> review（先审后发）> ok；打码的词替换为 *。
 */

export { CATEGORIES, BUILTIN_TERMS, isCategory, type Category, type ModerationAction, type Term };

/** Links that may appear in a solution (documentation and code hosting); administrators add more. */
export const DEFAULT_LINK_ALLOW = [
  "github.com",
  "gitee.com",
  "developer.mozilla.org",
  "docs.python.org",
  "python.org",
  "go.dev",
  "golang.org",
  "docs.oracle.com",
  "cppreference.com",
  "rust-lang.org",
  "typescriptlang.org",
  "nodejs.org",
  "react.dev",
  "vuejs.org",
  "postgresql.org",
  "dev.mysql.com",
  "redis.io",
  "kubernetes.io",
  "docker.com",
  "w3.org",
  "ietf.org",
  "rfc-editor.org",
  "wikipedia.org",
  "leetcode.cn",
  "leetcode.com",
];
const ALWAYS_OK_HOSTS = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?|example\.(com|org|net)|[\w-]+\.example(\.com)?|[\w-]+\.test|[\w-]+\.local)$/;

type Cell = { ch: string; start: number; end: number };

/** Each character after normalization, with the span of the original text it came from. */
function cells(text: string): Cell[] {
  const out: Cell[] = [];
  let i = 0;
  for (const cp of text) {
    const n = cp.normalize("NFKC").toLowerCase();
    for (const ch of n) out.push({ ch, start: i, end: i + cp.length });
    i += cp.length;
  }
  return out;
}

const WORD = /[\p{L}\p{N}]/u;
const ASCII_WORD = /^[a-z0-9]+$/;
const CN_DIGITS: Record<string, string> = { 零: "0", 〇: "0", 一: "1", 二: "2", 三: "3", 四: "4", 五: "5", 六: "6", 七: "7", 八: "8", 九: "9", 壹: "1", 贰: "2", 叁: "3", 肆: "4", 伍: "5", 陆: "6", 柒: "7", 捌: "8", 玖: "9", 幺: "1" };

export const compactTerm = (term: string) =>
  cells(term)
    .filter((c) => WORD.test(c.ch))
    .map((c) => c.ch)
    .join("");

export type Hit = { category: Category; action: ModerationAction; term: string; start: number; end: number };

/** Term hits in one text (positions in the original text). */
function termHits(text: string, terms: { term: string; key: string; category: Category; action: ModerationAction }[]): Hit[] {
  const all = cells(text);
  const words = all.filter((c) => WORD.test(c.ch));
  const compact = words.map((c) => c.ch).join("");
  const wide = all.map((c) => c.ch).join("");
  const hits: Hit[] = [];
  for (const t of terms) {
    if (!t.key) continue;
    if (ASCII_WORD.test(t.key)) {
      // English: whole words only (so "shit" is not found in "shitake", nor "tmd" in "tmdb").
      const re = new RegExp(`(?<![a-z0-9])${t.key}(?![a-z0-9])`, "g");
      for (const m of wide.matchAll(re)) hits.push({ ...t, start: all[m.index].start, end: all[m.index + m[0].length - 1].end });
      continue;
    }
    for (let at = compact.indexOf(t.key); at >= 0; at = compact.indexOf(t.key, at + 1)) {
      hits.push({ category: t.category, action: t.action, term: t.term, start: words[at].start, end: words[at + t.key.length - 1].end });
    }
  }
  return hits;
}

function hostAllowed(host: string, allow: string[]) {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/:\d+$/, "");
  return ALWAYS_OK_HOSTS.test(h) || allow.some((d) => h === d || h.endsWith(`.${d}`));
}

const BARE_TLD = "com|cn|net|org|top|xyz|vip|cc|io|me|info|club|site|shop|ltd|tk|ml|work|link|live|fun|wang|ink|pro|co";

/** Contact details and links. `prose`: the text part (code is only checked for explicit links). */
function ruleHits(text: string, allow: string[], prose: boolean): Hit[] {
  const all = cells(text);
  const wide = all.map((c) => CN_DIGITS[c.ch] ?? c.ch).join("");
  const hits: Hit[] = [];
  const add = (category: Category, m: RegExpMatchArray, term: string) =>
    hits.push({ category, action: "block", term, start: all[m.index!].start, end: all[m.index! + m[0].length - 1].end });

  for (const m of wide.matchAll(/https?:\/\/([^\s/?#"'<>()`]+)/g)) if (!hostAllowed(m[1], allow)) add("link", m, m[1].replace(/^www\./, ""));
  if (!prose) return hits;
  // Bare domains in prose ("xxx.top"), not method calls ("list.top()").
  for (const m of wide.matchAll(new RegExp(`(?<![\\w@/.:-])((?:[a-z0-9-]+\\.)+(?:${BARE_TLD}))(?![a-z0-9(-])`, "g"))) {
    if (!hostAllowed(m[1], allow)) add("link", m, m[1].replace(/^www\./, ""));
  }
  for (const m of wide.matchAll(/(?<!\d)1[3-9](?:[\s-]*\d){9}(?!\d)/g)) add("contact", m, "手机号");
  for (const m of wide.matchAll(/(?<![a-z0-9])(?:qq|扣扣|企鹅|q)[号:：\s]*\d{5,11}/g)) add("contact", m, "QQ 号");
  for (const m of wide.matchAll(/(?:微信|威信|薇信|徽信|v信)[号:：\s]*[a-z][-_a-z0-9]{5,19}/g)) add("contact", m, "微信号");
  // Latin spellings need a separator ("wxPython" is a library).
  for (const m of wide.matchAll(/(?<![a-z0-9])(?:vx|weixin|wechat|wx)[号:：\s]+[a-z][-_a-z0-9]{5,19}/g)) add("contact", m, "微信号");
  // A bare "v" only with 加 before it or a colon after it ("v1.2.3" is a version).
  for (const m of wide.matchAll(/(?:加\s*v|(?<![a-z0-9])v\s*[:：])\s*[:：]?\s*[a-z][-_a-z0-9]{5,19}/g)) add("contact", m, "微信号");
  for (const m of wide.matchAll(/[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}/g)) {
    const host = m[0].split("@")[1];
    if (!ALWAYS_OK_HOSTS.test(host)) add("contact", m, "邮箱");
  }
  return hits;
}

export type Compiled = { term: string; key: string; category: Category; action: ModerationAction }[];

/** Built-in terms plus the administrators' (theirs win on the same word). */
export function compileTerms(extra: Term[] = []): Compiled {
  const byKey = new Map<string, Compiled[number]>();
  for (const t of [...BUILTIN_TERMS, ...extra]) {
    const key = compactTerm(t.term);
    if (key) byKey.set(key, { ...t, key });
  }
  return [...byKey.values()];
}

function mask(text: string, hits: Hit[]) {
  const spans = hits
    .filter((h) => h.action === "mask")
    .map((h) => [h.start, h.end] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let out = "";
  let at = 0;
  for (const [s, e] of spans) {
    if (e <= at) continue;
    const from = Math.max(s, at);
    out += text.slice(at, from) + "*".repeat(Math.max(2, [...text.slice(from, e)].filter((ch) => WORD.test(ch)).length));
    at = e;
  }
  return out + text.slice(at);
}

export type Verdict = {
  verdict: "ok" | "review" | "block";
  text: string;
  code: string;
  hits: Omit<Hit, "start" | "end">[];
};

export function moderate(input: { text: string; code?: string }, terms: Compiled = compileTerms(), allow: string[] = DEFAULT_LINK_ALLOW): Verdict {
  const code = input.code ?? "";
  const textHits = [...termHits(input.text, terms), ...ruleHits(input.text, allow, true)];
  const codeHits = code ? [...termHits(code, terms), ...ruleHits(code, allow, false)] : [];
  const hits = [...textHits.sort((a, b) => a.start - b.start), ...codeHits.sort((a, b) => a.start - b.start)];
  const verdict = hits.some((h) => h.action === "block") ? "block" : hits.some((h) => h.action === "review") ? "review" : "ok";
  return {
    verdict,
    text: mask(input.text, textHits),
    code: mask(code, codeHits),
    hits: hits.map(({ category, action, term }) => ({ category, action, term })),
  };
}

/** What the author is told when a submission is refused: the kinds of problem, not a word list. */
export function blockMessage(v: Verdict) {
  const blocked = v.hits.filter((h) => h.action === "block");
  const cats = [...new Set(blocked.map((h) => h.category))];
  const links = [...new Set(blocked.filter((h) => h.category === "link").map((h) => h.term))];
  const parts = cats.map((c) => (c === "link" && links.length ? `${CATEGORIES[c]}（${links.slice(0, 3).join("、")}）` : CATEGORIES[c]));
  return `内容里有不允许发布的信息：${parts.join("、")}。请删改后再提交${links.length ? "；只能链接到文档和代码托管网站" : ""}。`;
}
