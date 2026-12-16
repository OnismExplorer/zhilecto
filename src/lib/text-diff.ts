/**
 * A small diff for showing what changed between two versions of a text: lines first, then the
 * characters inside a changed line (so one edited word in a long Chinese paragraph stands out
 * instead of the whole paragraph). Longest common subsequence; inputs past a size budget fall
 * back to "all removed, all added", which is still correct, only coarser.
 */
export type Op<T> = { type: "same" | "del" | "add"; items: T[] };

const BUDGET = 4_000_000;

/** Edit script turning `a` into `b`, as runs of kept, removed and added items. */
export function diffSeq<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean = (x, y) => x === y): Op<T>[] {
  // Common head and tail are cheap and usually most of a text.
  let start = 0;
  while (start < a.length && start < b.length && eq(a[start], b[start])) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && eq(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const ops: Op<T>[] = [];
  const push = (type: Op<T>["type"], item: T) => {
    const last = ops.at(-1);
    if (last?.type === type) last.items.push(item);
    else ops.push({ type, items: [item] });
  };
  a.slice(0, start).forEach((x) => push("same", x));
  if (midA.length * midB.length > BUDGET) {
    midA.forEach((x) => push("del", x));
    midB.forEach((x) => push("add", x));
  } else {
    const n = midA.length;
    const m = midB.length;
    // lcs[i][j]: length of the LCS of midA[i..] and midB[j..], in one flat array.
    const lcs = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * (m + 1) + j] = eq(midA[i], midB[j]) ? lcs[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(lcs[(i + 1) * (m + 1) + j], lcs[i * (m + 1) + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (eq(midA[i], midB[j])) {
        push("same", midA[i]);
        i++;
        j++;
      } else if (lcs[(i + 1) * (m + 1) + j] >= lcs[i * (m + 1) + j + 1]) push("del", midA[i++]);
      else push("add", midB[j++]);
    }
    while (i < n) push("del", midA[i++]);
    while (j < m) push("add", midB[j++]);
  }
  a.slice(endA).forEach((x) => push("same", x));
  return ops;
}

export type Segment = { type: "same" | "del" | "add"; text: string };
export type DiffLine =
  | { type: "same"; text: string }
  | { type: "del" | "add"; segments: Segment[] };

const toSegments = (ops: Op<string>[], keep: "del" | "add"): Segment[] =>
  ops.filter((o) => o.type === "same" || o.type === keep).map((o) => ({ type: o.type, text: o.items.join("") }));

/**
 * Lines of `before` and `after` as kept / removed / added. A removed line followed by an added
 * one (an edit) also marks which characters changed within it.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const ops = diffSeq(before.split("\n"), after.split("\n"));
  const out: DiffLine[] = [];
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    if (op.type === "same") {
      op.items.forEach((text) => out.push({ type: "same", text }));
      continue;
    }
    const next = ops[k + 1];
    if (op.type === "del" && next?.type === "add") {
      // Pair edited lines one to one; the rest are plain removals or additions.
      const pairs = Math.min(op.items.length, next.items.length);
      const dels: DiffLine[] = [];
      const adds: DiffLine[] = [];
      for (let p = 0; p < pairs; p++) {
        const chars = diffSeq([...op.items[p]], [...next.items[p]]);
        dels.push({ type: "del", segments: toSegments(chars, "del") });
        adds.push({ type: "add", segments: toSegments(chars, "add") });
      }
      op.items.slice(pairs).forEach((text) => dels.push({ type: "del", segments: [{ type: "del", text }] }));
      next.items.slice(pairs).forEach((text) => adds.push({ type: "add", segments: [{ type: "add", text }] }));
      out.push(...dels, ...adds);
      k++;
      continue;
    }
    op.items.forEach((text) => out.push({ type: op.type as "del" | "add", segments: [{ type: op.type as "del" | "add", text }] }));
  }
  return out;
}
