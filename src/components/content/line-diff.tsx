import { clsx } from "clsx";
import { diffLines } from "@/lib/text-diff";

/**
 * Line diff of two texts: removed lines on a red wash, added ones on green, and within an edited
 * line the changed characters marked stronger (history versions, code submissions).
 */
export function LineDiff({
  before,
  after,
  label = "差异",
  removed = "此版本中有、现在已删除：",
  added = "现在新增：",
  className,
}: {
  before: string;
  after: string;
  label?: string;
  /** Screen-reader prefixes of removed and added lines. */
  removed?: string;
  added?: string;
  className?: string;
}) {
  const lines = diffLines(before, after);
  return (
    <div className={clsx("overflow-x-auto py-2 font-mono text-[0.8125rem] leading-relaxed", className)} role="table" aria-label={label}>
      {lines.map((l, i) =>
        l.type === "same" ? (
          <div key={i} role="row" className="flex px-4 text-ink-3">
            <span aria-hidden="true" className="w-5 shrink-0 select-none" />
            <span className="break-words whitespace-pre-wrap">{l.text || " "}</span>
          </div>
        ) : (
          <div key={i} role="row" className={clsx("flex px-4", l.type === "del" ? "bg-again-soft/70 text-ink" : "bg-good-soft/70 text-ink")}>
            <span className={clsx("w-5 shrink-0 select-none font-semibold", l.type === "del" ? "text-again" : "text-good")}>
              {l.type === "del" ? "−" : "+"}
              <span className="sr-only">{l.type === "del" ? removed : added}</span>
            </span>
            <span className="min-w-0 break-words whitespace-pre-wrap">
              {l.segments.map((s, j) =>
                s.type === "same" ? (
                  <span key={j}>{s.text}</span>
                ) : (
                  <mark key={j} className={clsx("rounded-[3px] px-px text-inherit", s.type === "del" ? "bg-again/25 line-through decoration-again/60" : "bg-good/25")}>
                    {s.text}
                  </mark>
                ),
              )}
              {l.segments.every((s) => !s.text) && " "}
            </span>
          </div>
        ),
      )}
    </div>
  );
}
