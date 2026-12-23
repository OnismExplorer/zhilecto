"use client";

import { clsx } from "clsx";
import { CheckCircle2, ChevronDown, XCircle } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { CASE_LABELS, VERDICT_LABEL, type CodingStyle, type Verdict } from "@/lib/coding-task";
import { diffOutput, type DiffLine } from "@/lib/output-diff";

export type CaseResult = {
  label: string;
  verdict: Verdict;
  input?: string;
  expected?: string;
  actual?: string;
  /** What the answer logged: before a function's value, and on standard error. */
  logs?: string;
  message?: string;
  timeMs?: number;
  /** Opens on its own (the case an answer is stuck on). */
  open?: boolean;
};

export { CASE_LABELS };

/** Per-case verdicts; failed cases open to show input, and expected and actual output side by side with their differences marked. */
export function CaseResults({ title, results, summary, style = "stdio", anyAnswer = false, note }: { title: string; results: CaseResult[]; summary?: ReactNode; style?: CodingStyle; /** A checker decides: the expected output is only one of the right ones. */ anyAnswer?: boolean; note?: ReactNode }) {
  const passed = results.filter((r) => r.verdict === "AC").length;
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft" aria-label={title} aria-live="polite">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-meta font-semibold tracking-wide text-ink-2">{title}</h3>
        <span className={clsx("tabular text-sm font-medium", passed === results.length ? "text-good" : "text-again")}>{summary ?? `通过 ${passed} / ${results.length}`}</span>
      </div>
      {note && <p className="mb-3 text-xs text-ink-3">{note}</p>}
      <ul className="space-y-1.5">
        {results.map((r, i) => (
          // A new result for the row (another submission) starts from its own open state.
          <CaseRow key={`${i}:${r.verdict}:${r.open ?? ""}`} result={r} style={style} anyAnswer={anyAnswer} />
        ))}
      </ul>
    </section>
  );
}

function CaseRow({ result: r, style, anyAnswer }: { result: CaseResult; style: CodingStyle; anyAnswer: boolean }) {
  const ok = r.verdict === "AC";
  // A passed case opens too when there is something to see (its output, or what it logged).
  const detail = r.input !== undefined || !!r.message || r.actual !== undefined || !!r.logs;
  // Nothing ran for a compile error, or for cases left out after repeated timeouts.
  const timed = r.timeMs !== undefined && r.verdict !== "CE" && !(r.verdict === "TLE" && r.timeMs === 0);
  const [open, setOpen] = useState(r.open ?? (!ok && r.input !== undefined));
  const labels = anyAnswer ? { ...CASE_LABELS[style], expected: "参考输出（不唯一）" } : CASE_LABELS[style];
  const compare = !anyAnswer && r.verdict === "WA" && r.expected !== undefined && r.actual !== undefined;
  return (
    <li className={clsx("rounded-xl border", ok ? "border-good/20 bg-good-soft/40" : "border-again/20 bg-again-soft/40")}>
      <button
        type="button"
        disabled={!detail}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={detail ? open : undefined}
        className="flex min-h-10 w-full items-center gap-2.5 px-3 text-left text-sm disabled:cursor-default"
      >
        {ok ? <CheckCircle2 className="size-4 shrink-0 text-good" aria-hidden="true" /> : <XCircle className="size-4 shrink-0 text-again" aria-hidden="true" />}
        <span className="font-medium text-ink">{r.label}</span>
        <span className={clsx("text-meta", ok ? "text-good" : "text-again")}>{VERDICT_LABEL[r.verdict]}</span>
        {timed && <span className="tabular ml-auto text-xs text-ink-3">{r.timeMs} ms</span>}
        {detail && <ChevronDown className={clsx("size-4 shrink-0 text-ink-3 transition-transform", !timed && "ml-auto", open && "rotate-180")} aria-hidden="true" />}
      </button>
      {detail && open && (
        <div className="grid min-w-0 gap-2 border-t border-line/70 p-3 sm:grid-cols-2">
          {r.input !== undefined && <Output label={labels.input} text={r.input} className="sm:col-span-2" />}
          {compare ? (
            <OutputCompare expected={r.expected!} actual={r.actual!} labels={labels} />
          ) : (
            <>
              {r.expected !== undefined && <Output label={labels.expected} text={r.expected} className={r.actual === undefined ? "sm:col-span-2" : undefined} />}
              {r.actual !== undefined && <Output label={labels.actual} text={r.actual} />}
            </>
          )}
          {r.logs && <Output label="控制台" text={r.logs} className="sm:col-span-2" />}
          {r.message && <Output label="错误信息" text={r.message} className="sm:col-span-2" tone="error" />}
        </div>
      )}
    </li>
  );
}

export function Output({ label, text, className, tone }: { label: string; text: string; className?: string; tone?: "error" }) {
  return (
    <div className={clsx("min-w-0", className)}>
      <p className="mb-1 text-xs text-ink-3">{label}</p>
      <pre className={clsx("max-h-48 overflow-auto rounded-lg p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap", tone === "error" ? "bg-again-soft text-again" : "bg-surface-2 text-ink-2")}>
        {text || "（空）"}
      </pre>
    </div>
  );
}

/**
 * Expected and actual output side by side: lines that differ are tinted, the differing part of
 * each is marked (whitespace made visible), and a line above names what kind of difference it is.
 */
export function OutputCompare({ expected, actual, labels = CASE_LABELS.stdio }: { expected: string; actual: string; labels?: { expected: string; actual: string } }) {
  const diff = useMemo(() => diffOutput(expected, actual), [expected, actual]);
  return (
    <>
      {diff.hint && (
        <p className="text-xs font-medium text-again sm:col-span-2" data-testid="diff-hint">
          {diff.hint}
        </p>
      )}
      <DiffPane label={labels.expected} lines={diff.expected} empty={!expected} tone="expected" />
      <DiffPane label={labels.actual} lines={diff.actual} empty={!actual} tone="actual" />
    </>
  );
}

/** Spaces and tabs inside a marked span are drawn, so a difference of whitespace can be seen. */
const visible = (s: string) => s.replace(/ /g, "·").replace(/\t/g, "→");

function DiffPane({ label, lines, empty, tone }: { label: string; lines: DiffLine[]; empty: boolean; tone: "expected" | "actual" }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs text-ink-3">{label}</p>
      <pre className="max-h-56 overflow-auto rounded-lg bg-surface-2 py-2 font-mono text-xs leading-relaxed" aria-label={label}>
        {empty && <span className="block px-2.5 text-ink-3">（空）</span>}
        {lines.map((l, i) => (
          <span
            key={i}
            className={clsx("block min-h-[1.5em] px-2.5 whitespace-pre-wrap", l.state === "same" ? "text-ink-2" : "zl-diff-line text-ink")}
            data-diff={l.state === "same" ? undefined : l.state}
            data-side={tone}
          >
            {l.state === "changed" && l.from !== undefined && l.to !== undefined ? (
              <>
                {l.text.slice(0, l.from)}
                <mark className="zl-diff-mark" data-side={tone}>
                  {l.to > l.from ? visible(l.text.slice(l.from, l.to)) : "⁁"}
                </mark>
                {l.text.slice(l.to)}
              </>
            ) : l.state !== "same" && !l.text ? (
              <span className="text-ink-3">（空行）</span>
            ) : (
              l.text
            )}
          </span>
        ))}
      </pre>
    </div>
  );
}
