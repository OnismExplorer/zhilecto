/**
 * 默写对照: how much of each key point an answer written from memory covers. Words are compared,
 * not meanings: Chinese as overlapping character pairs, other text as words, minus filler. A
 * point counts as covered when at least half of its words appear in the answer, as touched on
 * from a quarter. The result only suggests a rating; the learner decides.
 */
import type { Rating } from "@/lib/review/scheduler";

export type PointCoverage = { text: string; coverage: number; status: "covered" | "partial" | "missed" };
export type RecallCheck = { points: PointCoverage[]; covered: number; score: number; suggested: Rating };

const STOP = new Set(["的", "了", "是", "和", "与", "或", "在", "就", "也", "都", "而", "及", "等", "把", "被", "对", "从", "到", "为", "以", "这", "那", "其", "之", "一个", "可以", "需要", "通过", "进行", "如果", "因为", "所以", "the", "a", "an", "of", "to", "and", "or", "in", "is", "are", "be", "for", "on", "with"]);

/** Key points from Markdown: list items (or lines), without the Markdown. */
export function keyPoints(md: string): string[] {
  return md
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^#{1,6}\s/.test(l) && !/^```/.test(l))
    .map((l) =>
      l
        .replace(/^([-*+]|\d+[.)])\s+/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[*_`~>]/g, "")
        .trim(),
    )
    .filter((l) => l.length >= 2);
}

/** The words of a text: CJK runs as character pairs (single characters kept), the rest as words. */
export function terms(text: string): Set<string> {
  const out = new Set<string>();
  const lower = text.toLowerCase();
  for (const run of lower.match(/[一-鿿]+/g) ?? []) {
    const chars = [...run].filter((c) => !STOP.has(c));
    if (chars.length === 1) out.add(chars[0]);
    for (let i = 0; i < chars.length - 1; i++) {
      const pair = chars[i] + chars[i + 1];
      if (!STOP.has(pair)) out.add(pair);
    }
  }
  for (const w of lower.match(/[a-z0-9][a-z0-9_.+#-]*/g) ?? []) {
    if (w.length >= 2 && !STOP.has(w)) out.add(w.replace(/[.-]+$/, ""));
  }
  return out;
}

/** The rating a share of covered key points suggests. */
export const ratingFor = (share: number): Rating => (share >= 0.75 ? "good" : share >= 0.4 ? "hard" : "again");

export function checkRecall(answer: string, keyPointsMd: string): RecallCheck | null {
  const points = keyPoints(keyPointsMd);
  const said = terms(answer);
  if (!points.length || !said.size) return null;
  const scored: PointCoverage[] = points.map((text) => {
    const need = terms(text);
    const hit = [...need].filter((t) => said.has(t)).length;
    const coverage = need.size ? hit / need.size : 0;
    return { text, coverage, status: coverage >= 0.5 ? "covered" : coverage >= 0.25 ? "partial" : "missed" };
  });
  const score = scored.reduce((s, p) => s + (p.status === "covered" ? 1 : p.status === "partial" ? 0.5 : 0), 0) / scored.length;
  return {
    points: scored,
    covered: scored.filter((p) => p.status === "covered").length,
    score,
    suggested: ratingFor(score),
  };
}
