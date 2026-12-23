import { synonymIndex, synonymKey } from "@/lib/synonyms";

/**
 * Chinese-aware keyword extraction for list search. Queries are split on whitespace and
 * punctuation; longer Chinese runs are segmented with Intl.Segmenter (ICU dictionary), runs of
 * single characters are merged back (ICU splits many technical terms such as 缓存 or 哈希),
 * and function words are dropped. Matching and ranking happen in SQL (see questions/knowledge
 * services): every term must match (AND); when nothing matches, a ranked partial match is used.
 */
const STOP_CHARS = new Set([..."的了与和及或是在吗呢啊吧呀之并"]);
const STOP_WORDS = new Set([
  "什么", "为什么", "怎么", "怎样", "如何", "哪些", "哪个", "有什么", "是什么", "一下", "之间", "以及", "还是",
  "或者", "请问", "简述", "说说", "介绍", "谈谈", "一个", "这个", "那个", "需要", "可以", "能否", "是否",
]);
const CJK = /[㐀-鿿豈-﫿]/;
export const MAX_TERMS = 6;

let segmenter: Intl.Segmenter | null | undefined;
function words(text: string): string[] {
  if (segmenter === undefined) {
    try {
      segmenter = new Intl.Segmenter("zh", { granularity: "word" });
    } catch {
      segmenter = null;
    }
  }
  if (!segmenter) return [...text];
  return [...segmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment);
}

export function searchTerms(query: string): string[] {
  const chunks = query
    .trim()
    .split(/[\s,，。.；;、!！?？:：()（）[\]【】"“”'‘’《》<>]+/)
    .filter(Boolean);
  const out: string[] = [];
  const push = (t: string) => {
    const term = t.trim();
    if (!term || STOP_WORDS.has(term) || (term.length === 1 && STOP_CHARS.has(term))) return;
    if (!out.some((o) => o.toLowerCase() === term.toLowerCase())) out.push(term);
  };
  for (const chunk of chunks) {
    if (!CJK.test(chunk) || chunk.length <= 4) {
      push(chunk);
      continue;
    }
    let run = "";
    const flush = () => {
      if (run.length >= 2) push(run);
      run = "";
    };
    for (const w of words(chunk)) {
      const single = w.length === 1 && CJK.test(w);
      if (single && !STOP_CHARS.has(w)) {
        run += w;
        continue;
      }
      flush();
      if (!single) push(w);
    }
    flush();
  }
  // Nothing meaningful left (e.g. only function words): fall back to the raw query.
  if (!out.length && query.trim()) out.push(query.trim().slice(0, 50));
  return out.slice(0, MAX_TERMS);
}

/** One thing searched for: the words typed (all of them), or any other way to say the same. */
export type TermGroup = { typed: string[]; alts: string[] };
export type SearchPlan = {
  /** The words typed. */
  terms: string[];
  /** Everything worth highlighting: the words typed and their synonyms. */
  marks: string[];
  /** Synonyms the search also looks for. */
  synonyms: string[];
  groups: TermGroup[];
};
/** Synonyms added per group of words. */
const MAX_ALTS = 5;
/** Without words that contain another of them ("unit testing" is found by "unit test"). */
const shortest = (words: string[]) => words.filter((w) => !words.some((o) => o !== w && w.toLowerCase().includes(o.toLowerCase())));
const wordChar = (c: string | undefined) => !!c && /[a-z0-9]/.test(c);

/**
 * What to search for: the words of the query, those that together name something with synonyms
 * ("event", "loop") grouped with them (事件循环). Synonyms only ever add matches.
 */
export function searchPlan(query: string, own: readonly (readonly string[])[] = []): SearchPlan {
  const terms = searchTerms(query);
  const text = synonymKey(query);
  const index = synonymIndex(own);
  const squash = (s: string) => synonymKey(s).replace(/ /g, "");
  const found = [...index.entries()]
    .filter(([key, words]) => {
      if (!words.length) return false;
      for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + 1)) {
        // A Latin word must stand on its own ("cache" is not in "cached").
        const end = at + key.length;
        if (!(wordChar(key[0]) && wordChar(text[at - 1])) && !(wordChar(key.at(-1)) && wordChar(text[end]))) return true;
      }
      return false;
    })
    .sort((a, b) => b[0].length - a[0].length);
  const taken = new Set<number>();
  const byFirst = new Map<number, TermGroup>();
  for (const [key, words] of found) {
    // The run of typed words that spells it; a last character may be missing, dropped as a word of
    // one character (二叉 | 搜索 | 树).
    const goal = squash(key);
    for (let i = 0; i < terms.length; i++) {
      let run = "";
      let j = i;
      while (j < terms.length && !taken.has(j) && run.length < goal.length) run += squash(terms[j++]);
      if (run !== goal && !(j - i > 1 && goal.length - run.length === 1 && goal.startsWith(run))) continue;
      for (let k = i; k < j; k++) taken.add(k);
      byFirst.set(i, { typed: terms.slice(i, j), alts: shortest(words).slice(0, MAX_ALTS) });
      break;
    }
  }
  const groups: TermGroup[] = [];
  terms.forEach((t, i) => {
    const g = byFirst.get(i);
    if (g) groups.push(g);
    else if (!taken.has(i)) groups.push({ typed: [t], alts: [] });
  });
  const synonyms = [...new Set(groups.flatMap((g) => g.alts))];
  return { terms, marks: [...terms, ...synonyms], synonyms, groups };
}

/** Splits text into plain/highlighted parts for the given terms (case-insensitive). */
export function highlightParts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const list = terms.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!list.length) return [{ text, hit: false }];
  const re = new RegExp(`(${list.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text
    .split(re)
    .filter(Boolean)
    .map((part) => ({ text: part, hit: list.some((t) => t.toLowerCase() === part.toLowerCase()) }));
}

export type MatchSnippet = { label: string; text: string };

/**
 * Where a search hit lies when the list does not show it: for the first term missing from the
 * text already shown, an excerpt of about `width` characters around its first occurrence in the
 * other fields (plain text, in the order given), with ellipses where it was cut.
 */
export function matchSnippet(shown: string, fields: { label: string; text: string }[], terms: string[], width = 72): MatchSnippet | null {
  const visible = shown.toLowerCase();
  for (const term of terms) {
    const needle = term.toLowerCase();
    if (!needle || visible.includes(needle)) continue;
    for (const field of fields) {
      const text = field.text.replace(/\s+/g, " ").trim();
      const at = text.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      // Some context before the hit, more after it (reading runs forwards).
      let start = Math.max(0, Math.min(at - Math.floor((width - term.length) / 3), text.length - width));
      // Begin at a clause when one starts shortly before the hit, rather than mid-word.
      const lead = text.slice(start, at);
      const clause = Math.max(...[..."。；，、！？,;!? "].map((c) => lead.lastIndexOf(c)));
      if (start > 0 && clause >= 0 && clause < lead.length - 1) start += clause + 1;
      const end = Math.min(text.length, start + width);
      return { label: field.label, text: (start > 0 ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "") };
    }
  }
  return null;
}
