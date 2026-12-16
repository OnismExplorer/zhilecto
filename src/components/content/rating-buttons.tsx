"use client";

import { clsx } from "clsx";
import { useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { describeInterval, RATING_LABEL, RATINGS, type Rating } from "@/lib/review/scheduler";

/** The row's travel under the finger: a third of it, never more than 24px (it stays on screen). */
const damp = (d: number) => Math.sign(d) * Math.min(24, Math.abs(d) * 0.3);

/** How far the finger travels before a swipe means a rating (px). */
const SWIPE_X = 56;
const SWIPE_UP = 44;

/**
 * The three self-ratings with the interval each would schedule (labels, not colors, carry meaning).
 * On touch screens the row also takes a swipe: ← 不会 · ↑ 模糊 · 熟悉 →. The row follows the
 * finger (damped), the rating it would give grows and says so, a tick of vibration marks the
 * threshold; letting go below it springs back. Taps still press the buttons.
 */
export function RatingButtons({
  onRate,
  saving,
  previews,
  disabled,
  shortcuts = true,
  suggested,
  swipe = true,
}: {
  onRate: (r: Rating) => void;
  saving?: Rating | null | string;
  previews?: Partial<Record<Rating, number>>;
  disabled?: boolean;
  shortcuts?: boolean;
  /** Highlighted as the suggestion (from automatic grading or the AI score); the user decides. */
  suggested?: Rating | null;
  swipe?: boolean;
}) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ dx: number; dy: number; target: Rating | null } | null>(null);
  const locked = disabled || !!saving;

  const targetOf = (dx: number, dy: number): Rating | null => {
    if (-dy > SWIPE_UP && -dy > Math.abs(dx)) return "hard";
    if (dx <= -SWIPE_X) return "again";
    if (dx >= SWIPE_X) return "good";
    return null;
  };

  return (
    <div data-tour="rate">
      <div
        className={clsx("relative grid grid-cols-3 gap-2 sm:gap-3", swipe && "pointer-coarse:touch-none")}
        role="group"
        aria-label="自评"
        style={
          drag
            ? { transform: `translate(${damp(drag.dx)}px, ${damp(Math.min(0, drag.dy))}px)` }
            : { transform: "none", transition: "transform var(--spring-bouncy-ms) var(--spring-bouncy)" }
        }
        onPointerDown={(e) => {
          if (!swipe || locked || e.pointerType === "mouse") return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          dragged.current = false;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (!dragged.current) {
            if (Math.hypot(dx, dy) < 10) return;
            dragged.current = true;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* the pointer is already gone */
            }
          }
          const target = targetOf(dx, dy);
          if (target && target !== drag?.target) navigator.vibrate?.(8);
          setDrag({ dx, dy, target });
        }}
        onPointerUp={() => {
          const t = drag?.target;
          start.current = null;
          setDrag(null);
          if (t && !locked) onRate(t);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDrag(null);
        }}
        // A swipe is not also a tap on the button it started on.
        onClickCapture={(e) => {
          if (dragged.current) {
            e.preventDefault();
            e.stopPropagation();
            dragged.current = false;
          }
        }}
      >
        {RATINGS.map((r, idx) => (
          <button
            key={r}
            type="button"
            onClick={() => onRate(r)}
            disabled={locked}
            className={clsx(
              "relative flex h-16 flex-col items-center justify-center rounded-2xl border text-body font-semibold transition-all active:scale-[0.98] disabled:opacity-60",
              suggested === r && "ring-2 ring-current ring-offset-2 ring-offset-surface",
              drag?.target === r && "z-10 scale-[1.06] shadow-float",
              drag && drag.target && drag.target !== r && "opacity-45",
              r === "again" && "border-again/20 bg-again-soft text-again hover:border-again/40",
              r === "hard" && "border-hard/20 bg-hard-soft text-hard hover:border-hard/40",
              r === "good" && "border-pine/20 bg-good-soft text-good hover:border-pine/40",
            )}
          >
            <span className="flex items-center gap-1.5">
              {saving === r && <Spinner className="size-4" />}
              {RATING_LABEL[r]}
              {shortcuts && <kbd className="hidden rounded-md border border-current/20 px-1.5 text-3xs font-normal opacity-60 lg:inline">{idx + 1}</kbd>}
            </span>
            {previews?.[r] !== undefined && <span className="text-2xs font-normal opacity-75">{describeInterval(previews[r]!)}后</span>}
            {suggested === r && (
              <span className="absolute -top-2.5 rounded-full bg-surface px-1.5 text-3xs font-medium shadow-soft">建议</span>
            )}
          </button>
        ))}
      </div>
      {swipe && (
        <p className="mt-2 hidden text-center text-2xs text-ink-3 pointer-coarse:block" aria-live="polite">
          {drag?.target ? `松手：${RATING_LABEL[drag.target]}` : "也可以滑动：← 不会 · ↑ 模糊 · 熟悉 →"}
        </p>
      )}
    </div>
  );
}
