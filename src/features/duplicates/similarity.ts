/**
 * How alike two questions read (pure). A text becomes weighted tokens: whole Latin words and
 * numbers, pairs of neighbouring CJK characters, and operators (so "== 和 ===" is not empty).
 * Phrases that only introduce a question ("简述", "什么是") carry no meaning and are dropped. The
 * score is Dice's coefficient, 0–1; different numbers ("HTTP/1.1" and "HTTP/2") lower it.
 */
const FILLER = /什么是|是什么|有哪些|哪些|请你?|简述|谈谈|说说|讲讲|聊聊|[说讲谈][一]?下|介绍一?下?|解释一?下|描述一?下|你对|的理解|[的了吗呢]/g;
const TOKEN = /[a-z][a-z0-9_]*|\d+(?:\.\d+)*|[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+|[=+\-*/&|!<>^%~?]+/g;

export type Tokens = { weights: Map<string, number>; total: number; numbers: string };

function read(text: string): Tokens {
  const weights = new Map<string, number>();
  const numbers: string[] = [];
  let total = 0;
  const add = (token: string, weight: number) => {
    weights.set(token, (weights.get(token) ?? 0) + weight);
    total += weight;
  };
  for (const [t] of text.matchAll(TOKEN)) {
    const c = t.charCodeAt(0);
    if (c >= 0x3040) {
      if (t.length === 1) add(t, 0.5);
      else for (let i = 0; i < t.length - 1; i++) add(t.slice(i, i + 2), 1);
    } else if (/\d/.test(t[0])) {
      add(t, 1);
      numbers.push(t);
    } else if (/[a-z]/.test(t[0])) add(t, 2);
    else if (t !== "?" && t !== "/" && t !== "-") add(t, 1);
  }
  return { weights, total, numbers: numbers.sort().join(" ") };
}

export function tokenize(text: string): Tokens {
  const plain = text.normalize("NFKC").toLowerCase();
  const tokens = read(plain.replace(FILLER, " "));
  return tokens.total > 0 ? tokens : read(plain);
}

function dice(shared: number, a: Tokens, b: Tokens): number {
  const score = (2 * shared) / (a.total + b.total);
  return a.numbers === b.numbers ? score : score * 0.8;
}

export function similarity(a: Tokens, b: Tokens): number {
  if (!a.total || !b.total) return 0;
  const [small, large] = a.weights.size <= b.weights.size ? [a, b] : [b, a];
  let shared = 0;
  for (const [t, w] of small.weights) shared += Math.min(w, large.weights.get(t) ?? 0);
  return dice(shared, a, b);
}

export const pairKey = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`);

/** Largest group shown together; the rest follows once these are merged. */
export const GROUP_MAX = 12;

export type SimilarGroup = { ids: string[]; score: number };

/** Closest partners remembered per item (a library may hold hundreds of questions from one template). */
const NEAR_MAX = 60;

/**
 * Groups of items at least `threshold` alike, the closest first; pairs in `distinct` are left out.
 * Every member is that similar to the group's first item. All pairs are scored: walking, for each
 * item, the earlier items that share each of its tokens adds up the shared weights.
 */
export function similarGroups(items: { id: string; text: string }[], threshold: number, distinct: ReadonlySet<string> = new Set()): SimilarGroup[] {
  const docs = items.map((i) => ({ id: i.id, tokens: tokenize(i.text) })).filter((d) => d.tokens.total > 0);
  const postings = new Map<string, { doc: number[]; weight: number[] }>();
  const shared = new Float64Array(docs.length);
  const near: [doc: number, score: number][][] = docs.map(() => []);
  const closest = (i: number) => near[i].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const link = (i: number, j: number, score: number) => {
    near[i].push([j, score]);
    if (near[i].length >= NEAR_MAX * 2) closest(i).length = NEAR_MAX;
  };
  docs.forEach(({ id, tokens }, i) => {
    const met: number[] = [];
    for (const [t, w] of tokens.weights) {
      const list = postings.get(t);
      if (!list) {
        postings.set(t, { doc: [i], weight: [w] });
        continue;
      }
      for (let k = 0; k < list.doc.length; k++) {
        const j = list.doc[k];
        if (shared[j] === 0) met.push(j);
        shared[j] += Math.min(w, list.weight[k]);
      }
      list.doc.push(i);
      list.weight.push(w);
    }
    for (const j of met) {
      const other = docs[j].tokens;
      const score = dice(shared[j], tokens, other);
      shared[j] = 0;
      if (score < threshold || distinct.has(pairKey(id, docs[j].id))) continue;
      link(i, j, score);
      link(j, i, score);
    }
  });

  const order = docs.map((_, i) => i).filter((i) => near[i].length > 0);
  for (const i of order) closest(i);
  order.sort((a, b) => near[b][0][1] - near[a][0][1] || near[b].length - near[a].length || a - b);
  const taken = new Set<number>();
  const groups: SimilarGroup[] = [];
  for (const i of order) {
    if (taken.has(i)) continue;
    const members = near[i].filter(([j]) => !taken.has(j)).slice(0, GROUP_MAX - 1);
    if (!members.length) continue;
    for (const [j] of members) taken.add(j);
    taken.add(i);
    groups.push({ ids: [docs[i].id, ...members.map(([j]) => docs[j].id)], score: members[0][1] });
  }
  return groups.sort((a, b) => b.score - a.score);
}
