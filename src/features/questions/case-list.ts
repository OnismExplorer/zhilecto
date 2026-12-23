import type { CodingCase } from "@/lib/coding-task";

/** Finding and changing cases in a long list of them (pure; used by the case table of the editor). */
export type CaseKind = "sample" | "hidden";
/** `no` counts from 1 over all cases, public samples first; `index` is the place in the list of its kind. */
export type CaseRow = { kind: CaseKind; index: number; no: number; c: CodingCase };
export type CaseView = "all" | "sample" | "hidden" | "missing" | "repeated";

export const caseRows = (samples: CodingCase[], hidden: CodingCase[]): CaseRow[] =>
  [...samples.map((c, index) => ({ kind: "sample" as const, index, c })), ...hidden.map((c, index) => ({ kind: "hidden" as const, index, c }))].map((r, i) => ({ ...r, no: i + 1 }));

/** No expected output yet, although there is an input to compute one from. */
export const isMissing = (c: CodingCase) => !c.expected && !!c.stdin.trim();

/** Rows whose input an earlier case has already. */
export function repeatedRows(rows: CaseRow[]): Set<CaseRow> {
  const seen = new Set<string>();
  const repeated = new Set<CaseRow>();
  for (const r of rows) {
    if (seen.has(r.c.stdin)) repeated.add(r);
    else seen.add(r.c.stdin);
  }
  return repeated;
}

/** `#12` or `#100-200`: cases by their number. */
export function parseNumbers(query: string): { from: number; to: number } | null {
  const m = /^[#＃]\s*(\d+)\s*(?:[-–~～]\s*[#＃]?\s*(\d+))?$/.exec(query.trim());
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2] ?? m[1]);
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

/** The rows of a view that match a search: text in the input or the expected output, or case numbers. */
export function findCases(rows: CaseRow[], view: CaseView, query: string, repeated: Set<CaseRow> = repeatedRows(rows)): CaseRow[] {
  const numbers = parseNumbers(query);
  const needle = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (view === "missing" ? !isMissing(r.c) : view === "repeated" ? !repeated.has(r) : view !== "all" && r.kind !== view) return false;
    if (numbers) return r.no >= numbers.from && r.no <= numbers.to;
    return !needle || r.c.stdin.toLowerCase().includes(needle) || r.c.expected.toLowerCase().includes(needle);
  });
}

const PREVIEW_CHARS = 160;

/** One line of a text to show in the table: the line a search matches (from just before the match), else its first line that is not empty. */
export function previewLine(text: string, query = ""): { line: string; lines: number; bytes: number } {
  const all = text.split("\n");
  if (all.at(-1) === "") all.pop();
  const needle = parseNumbers(query) ? "" : query.trim().toLowerCase();
  const hit = needle ? all.find((l) => l.toLowerCase().includes(needle)) : undefined;
  let line = hit ?? all.find((l) => l.trim()) ?? "";
  const at = hit === undefined ? 0 : hit.toLowerCase().indexOf(needle);
  if (at > 12) line = `…${line.slice(at - 8)}`;
  return { line: line.slice(0, PREVIEW_CHARS), lines: all.length, bytes: new TextEncoder().encode(text).length };
}

/** Puts removed cases back where they were, into lists that may have changed since. */
export function putBack(list: CodingCase[], removed: CaseRow[], kind: CaseKind): CodingCase[] {
  const next = [...list];
  for (const r of removed.filter((x) => x.kind === kind).sort((a, b) => a.index - b.index)) next.splice(Math.min(r.index, next.length), 0, r.c);
  return next;
}
