/**
 * Where an actual output differs from the expected one, for showing a failed case: lines are
 * paired by position, the differing part of each changed line is marked, and a hint names the
 * kind of difference (only whitespace, a missing newline, a different number of lines …).
 */
export type DiffLine = { text: string; state: "same" | "changed" | "missing" | "extra"; from?: number; to?: number };
export type OutputDiff = { expected: DiffLine[]; actual: DiffLine[]; firstLine: number | null; hint: string | null };

const MAX_LINES = 400;

function lines(s: string): { list: string[]; newline: boolean } {
  const t = s.replace(/\r\n/g, "\n");
  const list = t.split("\n");
  const newline = t.endsWith("\n");
  if (newline) list.pop();
  return { list, newline };
}

/** The changed span of `a` against `b`: after their common start, before their common end. */
function span(a: string, b: string): { from: number; to: number } {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return { from: p, to: Math.max(p, a.length - s) };
}

const tokens = (s: string) => (s.trim() ? s.trim().split(/\s+/) : []);

export function diffOutput(expected: string, actual: string): OutputDiff {
  const e = lines(expected), a = lines(actual);
  const n = Math.min(Math.max(e.list.length, a.list.length), MAX_LINES);
  const exp: DiffLine[] = [], act: DiffLine[] = [];
  let firstLine: number | null = null;
  for (let i = 0; i < n; i++) {
    const x = e.list[i], y = a.list[i];
    if (x !== undefined && y !== undefined) {
      if (x === y) {
        exp.push({ text: x, state: "same" });
        act.push({ text: y, state: "same" });
      } else {
        firstLine ??= i;
        exp.push({ text: x, state: "changed", ...span(x, y) });
        act.push({ text: y, state: "changed", ...span(y, x) });
      }
    } else if (x !== undefined) {
      firstLine ??= i;
      exp.push({ text: x, state: "missing" });
    } else if (y !== undefined) {
      firstLine ??= i;
      act.push({ text: y, state: "extra" });
    }
  }
  return { expected: exp, actual: act, firstLine, hint: hint(expected, actual, e, a, firstLine) };
}

function hint(expected: string, actual: string, e: ReturnType<typeof lines>, a: ReturnType<typeof lines>, firstLine: number | null): string | null {
  const norm = (s: string) => s.replace(/\r\n/g, "\n");
  if (norm(expected) === norm(actual)) return null;
  if (firstLine === null && e.newline !== a.newline) return e.newline ? "末尾少了一个换行" : "末尾多了一个换行";
  if (!actual.trim()) return "没有任何输出";
  if (norm(expected).trimEnd() === norm(actual).trimEnd()) return "只有末尾的空白或空行不同";
  if (e.list.length === a.list.length && e.list.every((l, i) => l.trimEnd() === a.list[i].trimEnd())) return "只有行尾空格不同";
  if (JSON.stringify(tokens(expected)) === JSON.stringify(tokens(actual))) return "内容相同，只有空格或换行的位置不同";
  if (e.list.length !== a.list.length && firstLine !== null && firstLine >= Math.min(e.list.length, a.list.length)) {
    return `行数不同：期望 ${e.list.length} 行，实际 ${a.list.length} 行`;
  }
  return firstLine === null ? null : `从第 ${firstLine + 1} 行开始不同`;
}
