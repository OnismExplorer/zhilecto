import { mdToPlain } from "@/lib/plain-text";
import { matchKey } from "@/lib/cloze";
import type { TermGroup } from "@/lib/search";

/**
 * 问资料: cutting notes and answers into passages, and finding the ones a question is about.
 * Passages follow the headings of a text; long sections are cut between paragraphs.
 */
export type Passage = { heading: string; text: string };
const TARGET = 900;

export function splitPassages(md: string, target = TARGET): Passage[] {
  const out: Passage[] = [];
  let heading = "";
  let buf: string[] = [];
  let size = 0;
  let fence = "";
  const flush = () => {
    const text = buf.join("\n").trim();
    if (text) out.push({ heading, text });
    buf = [];
    size = 0;
  };
  for (const line of md.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    const h = !fence && !mark ? /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (h) {
      flush();
      heading = mdToPlain(h[1], 80);
      continue;
    }
    // Between paragraphs or list items once it is long enough; anywhere when one line follows another for ever.
    if (!fence && buf.length && size + line.length > target && (!line.trim() || /^([-*+]|\d+\.)\s/.test(line) || !buf.at(-1)!.trim() || size > target * 2)) flush();
    if (line.length > target * 2 && !fence) {
      for (let i = 0; i < line.length; i += target) {
        buf.push(line.slice(i, i + target));
        flush();
      }
      continue;
    }
    buf.push(line);
    size += line.length + 1;
    if (mark) fence = fence ? (mark[0] === fence[0] && mark.length >= fence.length ? "" : fence) : mark;
  }
  flush();
  return out;
}

/** Words that only say "in my notes" or "tell me": the question is about the rest. */
const ASKING =
  /(?:在|从)?我?的?(?:笔记|题库|知识库|资料|知识点|题目)(?:里面|当中|里|中|上)?(?:是|有)?|我(?:之前|以前|上次)?(?:是)?(?:记|写|整理|学)过?的?|(?:怎么|如何|怎样)(?:讲|说|写|记|解释|回答|理解)的?|(?:讲|说|写|记)了(?:些|哪些)?什么|有没有(?:讲|说|写|记)?(?:过|到)?|帮我|告诉我|总结(?:一下|下)?|归纳(?:一下|下)?|列(?:一下|出)|相关的?(?:内容|知识)?|关于|请|吗|呢|为什么|有哪些|有什么|是什么|哪些|哪个|什么|怎么|如何|怎样|那么?|这个?|它们?的?/g;
/** 的 and 了 cling to the word before them in a short question ("挥手的"). */
const PARTICLE = /(目的|的确|了解)|[的了]/g;

/** The question without those words (or as it is, when nothing else is left). */
export function askedAbout(question: string): string {
  const rest = question.replace(ASKING, " ").replace(PARTICLE, (_, word: string | undefined) => word ?? " ").replace(/[?？。！!]+\s*$/, "").replace(/\s+/g, " ").trim();
  return matchKey(rest).length >= 2 ? rest : question.trim();
}

export type Candidate<T> = { doc: T; title: string; heading: string; text: string };

/**
 * The passages that say most about the asked words, best first: rarer words count more, words in
 * the title or heading count again, and one document gives at most `perDoc` passages.
 */
export function rankPassages<T>(all: Candidate<T>[], groups: TermGroup[], { limit, perDoc, chars }: { limit: number; perDoc: number; chars: number }): Candidate<T>[] {
  const texts = all.map((c) => ({ body: c.text.toLowerCase(), head: `${c.title}\n${c.heading}`.toLowerCase() }));
  const words = groups.map((g) => ({ typed: g.typed.map((w) => w.toLowerCase()), alts: g.alts.map((w) => w.toLowerCase()) }));
  const count = (text: string, word: string) => (word ? text.split(word).length - 1 : 0);
  const hits = (text: string, g: (typeof words)[number]) => {
    const typed = Math.min(...g.typed.map((w) => count(text, w)));
    const part = g.typed.filter((w) => text.includes(w)).length / g.typed.length;
    return Math.max(typed, part < 1 ? part * 0.5 : 0, ...g.alts.map((w) => count(text, w) * 0.8));
  };
  const weights = words.map((g) => Math.log(1 + all.length / (1 + texts.filter((t) => hits(t.body, g) > 0 || hits(t.head, g) > 0).length)) + 0.3);
  const scored = all
    .map((c, i) => ({
      c,
      score: words.reduce((sum, g, k) => {
        const body = hits(texts[i].body, g);
        const head = hits(texts[i].head, g);
        return sum + weights[k] * ((body * 2) / (body + 1.2) + (head > 0 ? 1.4 : 0));
      }, 0),
    }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  // Far weaker ones only distract.
  const floor = (scored[0]?.score ?? 0) * 0.25;
  const used = new Map<T, number>();
  const out: Candidate<T>[] = [];
  let total = 0;
  for (const { c, score } of scored) {
    if (out.length >= limit || score < floor) break;
    const n = used.get(c.doc) ?? 0;
    if (n >= perDoc || (out.length && total + c.text.length > chars)) continue;
    used.set(c.doc, n + 1);
    total += c.text.length;
    out.push(c);
  }
  return out;
}

/** Letters and digits of the first words of a passage, to find it on its page (see FindPassage). */
export function passageKey(text: string): string {
  const prose = text.replace(/(`{3,}|~{3,})[\s\S]*?(\1|$)/g, "\n").split("\n");
  for (const line of prose) {
    if (/\$|^\s*\|?[\s|:-]+\|?\s*$/.test(line)) continue;
    const key = matchKey(mdToPlain(line.split("|").find((c) => c.trim()) ?? "", 400)).slice(0, 32);
    if (key.length >= 4) return key;
  }
  return "";
}

const NOT_PROSE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$)/;

/**
 * Citations of an answer ("[2]", "[1, 3]"): numbered anew in the order they appear, without those that name no
 * source. `render` writes one (not inside code or formulas).
 */
export function citations(md: string, sources: number, render: (n: number) => string): { md: string; order: number[] } {
  const order: number[] = [];
  const out = md
    .split(NOT_PROSE)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(/\s?[[【]\s*(\d{1,2}(?:\s*[,，、]\s*\d{1,2})*)\s*[\]】](?!\()/g, (_, list: string) =>
            list
              .split(/[,，、]/)
              .map(Number)
              .filter((n) => n >= 1 && n <= sources)
              .map((n) => {
                if (!order.includes(n)) order.push(n);
                return render(order.indexOf(n) + 1);
              })
              .join(""),
          ),
    )
    .join("");
  return { md: out, order };
}
