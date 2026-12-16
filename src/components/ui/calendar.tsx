"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { addDays, addMonths, fromKey, toKey, type DayKey } from "@/lib/date-parse";
import { animateSpring, prefersReducedMotion } from "@/lib/motion/spring";

/**
 * One month, and the levels above it. The month grid is the place you pick a day; its title
 * zooms out to the twelve months of the year and from there to the years of the decade, and
 * picking one zooms back in from where you clicked (semantic zoom, rather than three separate
 * panels that swap). One selection pill and one hover light glide from cell to cell instead of
 * each cell lighting up on its own, months slide in from the side you are heading to, and the
 * title's numbers roll. Range mode draws the band between the ends, and while the second end is
 * being chosen, a lighter band follows the pointer.
 *
 * The month on show is controlled (`view`, the first of the month) so two panels can be linked.
 */

export type Level = "day" | "month" | "year";
const WEEK = ["一", "二", "三", "四", "五", "六", "日"];
const firstOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const sameMonth = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();

export type CalendarProps = {
  view: Date;
  onView: (first: Date) => void;
  selected?: DayKey | null;
  /** Range mode: the two ends so far, and the day under the pointer while the second is chosen. */
  range?: { start: DayKey | null; end: DayKey | null; preview?: DayKey | null };
  /** A day being typed (shown as a ring until it is confirmed). */
  ghost?: DayKey | null;
  onPick: (key: DayKey) => void;
  onHover?: (key: DayKey | null) => void;
  disabled?: (key: DayKey) => boolean;
  /** Linked panels: hide the arrow that points at the other panel. */
  arrows?: { prev?: boolean; next?: boolean };
  /** Days of the neighbouring months: shown muted (default) or left out (linked panels). */
  outside?: "show" | "hide";
  className?: string;
};

export function Calendar({ view, onView, selected, range, ghost, onPick, onHover, disabled, arrows, outside = "show", className }: CalendarProps) {
  const [level, setLevel] = useState<Level>("day");
  const [focusKey, setFocusKey] = useState<DayKey | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const glide = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // Direction of the last move (title roll and slide), and where a zoom in starts from.
  const motion = useRef<{ dir: number; origin: string | null; kind: "slide" | "zoom-in" | "zoom-out" | null }>({ dir: 0, origin: null, kind: null });
  const [roll, setRoll] = useState({ n: 0, dir: 1 });

  const today = toKey(new Date());
  const isOff = (k: DayKey) => !!disabled?.(k);

  const go = (first: Date) => {
    const d = Math.sign(first.getTime() - view.getTime());
    if (!d) return;
    motion.current = { dir: d, origin: null, kind: level === "day" ? "slide" : null };
    setRoll((r) => ({ n: r.n + 1, dir: d }));
    onView(first);
  };
  const step = (n: number) => go(level === "day" ? addMonths(view, n) : new Date(view.getFullYear() + n * (level === "year" ? 10 : 1), view.getMonth(), 1));
  const zoom = (to: Level, first: Date, origin: string | null) => {
    motion.current = { dir: 0, origin, kind: (to === "day" || (to === "month" && level === "year")) ? "zoom-in" : "zoom-out" };
    setLevel(to);
    if (!sameMonth(first, view)) onView(first);
  };

  // Play the move that led to this render: slide sideways for a new month, zoom for a level.
  useLayoutEffect(() => {
    const m = motion.current;
    const el = body.current;
    if (!m.kind || !el || prefersReducedMotion()) return;
    motion.current = { ...m, kind: null };
    if (m.kind === "slide") {
      void animateSpring(el, [{ transform: `translateX(${m.dir * 28}px)`, opacity: 0.15, filter: "blur(2px)" }, { transform: "none", opacity: 1, filter: "none" }], { spring: "snappy", fill: "none" });
    } else {
      el.style.transformOrigin = m.origin ?? "50% 40%";
      const from = m.kind === "zoom-in" ? "scale(0.55)" : "scale(1.25)";
      void animateSpring(el, [{ transform: from, opacity: 0 }, { transform: "none", opacity: 1 }], { spring: "smooth", fill: "none" });
    }
  });

  // Keep keyboard focus on the focused cell as it moves (only when focus is already inside).
  useEffect(() => {
    if (!focusKey || !root.current?.contains(document.activeElement)) return;
    root.current.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus();
  }, [focusKey, level, view]);

  const days = (() => {
    const start = addDays(view, -((view.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  })();
  const inView = (k: DayKey) => k.slice(0, 7) === toKey(view).slice(0, 7);
  const tabKey = focusKey && inView(focusKey) ? focusKey : selected && inView(selected) ? selected : ghost && inView(ghost) ? ghost : today.slice(0, 7) === toKey(view).slice(0, 7) ? today : toKey(view);

  const onDayKey = (e: KeyboardEvent) => {
    const cur = fromKey(tabKey)!;
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(cur, -1),
      ArrowRight: () => addDays(cur, 1),
      ArrowUp: () => addDays(cur, -7),
      ArrowDown: () => addDays(cur, 7),
      PageUp: () => addMonths(cur, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(cur, e.shiftKey ? 12 : 1),
      Home: () => addDays(cur, -((cur.getDay() + 6) % 7)),
      End: () => addDays(cur, 6 - ((cur.getDay() + 6) % 7)),
    };
    if (moves[e.key]) {
      e.preventDefault();
      const n = moves[e.key]();
      setFocusKey(toKey(n));
      if (!sameMonth(n, view)) go(firstOf(n));
      if (range) onHover?.(toKey(n));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!isOff(tabKey)) onPick(tabKey);
    }
  };

  // Single selection: one pill that glides between cells (hidden when the day is in another month).
  const selIndex = selected && !range ? days.findIndex((d) => toKey(d) === selected) : -1;
  const selShown = selIndex >= 0 && (outside === "show" || inView(selected!));

  const showGlide = (i: number | null) => {
    const g = glide.current;
    if (!g) return;
    if (i === null) return g.removeAttribute("data-on");
    g.style.setProperty("--c", String(i % 7));
    g.style.setProperty("--r", String(Math.floor(i / 7)));
    if (!g.hasAttribute("data-on")) {
      // Appear in place, then travel.
      g.setAttribute("data-place", "");
      requestAnimationFrame(() => g.removeAttribute("data-place"));
    }
    g.setAttribute("data-on", "");
  };

  const rs = range?.start ?? null;
  const re = range?.end ?? (range?.start && range.preview ? range.preview : null);
  const [lo, hi] = rs && re ? (rs <= re ? [rs, re] : [re, rs]) : [null, null];
  const previewing = !!(range && range.start && !range.end && range.preview);

  const title = (
    <div className="zl-cal-title" key={roll.n} style={{ "--dir": roll.dir } as CSSProperties}>
      {level !== "year" && (
        <button type="button" className="zl-cal-title-btn" onClick={() => zoom("year", view, null)} aria-label={`${view.getFullYear()} 年，选择年份`}>
          {view.getFullYear()} 年
        </button>
      )}
      {level === "day" && (
        <button type="button" className="zl-cal-title-btn" onClick={() => zoom("month", view, null)} aria-label={`${view.getMonth() + 1} 月，选择月份`}>
          {view.getMonth() + 1} 月
        </button>
      )}
      {level === "year" && (
        <span className="zl-cal-title-btn" aria-hidden="true">
          {Math.floor(view.getFullYear() / 10) * 10} – {Math.floor(view.getFullYear() / 10) * 10 + 9}
        </span>
      )}
    </div>
  );

  return (
    <div ref={root} className={clsx("zl-cal", className)} data-level={level}>
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <NavButton hidden={arrows?.prev === false} label={level === "day" ? "上个月" : level === "month" ? "上一年" : "上个十年"} onClick={() => step(-1)}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </NavButton>
        <div className="flex min-w-0 flex-1 justify-center overflow-hidden" aria-live="polite">
          {title}
        </div>
        <NavButton hidden={arrows?.next === false} label={level === "day" ? "下个月" : level === "month" ? "下一年" : "下个十年"} onClick={() => step(1)}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </NavButton>
      </div>

      <div ref={body} className="zl-cal-body">
        {level === "day" && (
          <>
            <div className="grid grid-cols-7 text-center text-2xs text-ink-3" aria-hidden="true">
              {WEEK.map((w, i) => (
                <div key={w} className={clsx("py-1.5", i >= 5 && "text-clay")}>
                  {w}
                </div>
              ))}
            </div>
            <div role="grid" aria-label={`${view.getFullYear()} 年 ${view.getMonth() + 1} 月`} className="zl-cal-grid" onKeyDown={onDayKey} onPointerLeave={() => (showGlide(null), onHover?.(null))}>
              <span ref={glide} className="zl-cal-glide" aria-hidden="true" />
              {selShown && <span className="zl-cal-pill" style={{ "--c": selIndex % 7, "--r": Math.floor(selIndex / 7) } as CSSProperties} aria-hidden="true" />}
              {Array.from({ length: 6 }, (_, row) => (
                <div role="row" key={row} className="contents">
                  {days.slice(row * 7, row * 7 + 7).map((d, col) => {
                    const k = toKey(d);
                    const out = !inView(k);
                    const hidden = out && outside === "hide";
                    const off = isOff(k);
                    const i = row * 7 + col;
                    const inBand = !!(lo && hi && k >= lo && k <= hi && !hidden);
                    return (
                      <button
                        key={k}
                        type="button"
                        role="gridcell"
                        data-key={k}
                        tabIndex={k === tabKey ? 0 : -1}
                        disabled={off || hidden}
                        aria-selected={k === selected || k === rs || k === range?.end}
                        aria-current={k === today ? "date" : undefined}
                        aria-label={`${d.getMonth() + 1} 月 ${d.getDate()} 日${k === today ? "，今天" : ""}`}
                        onClick={() => onPick(k)}
                        onPointerEnter={() => {
                          if (!off && !hidden) showGlide(i);
                          onHover?.(off || hidden ? null : k);
                        }}
                        onFocus={() => setFocusKey(k)}
                        className="zl-cal-day"
                        data-out={out || undefined}
                        data-hidden={hidden || undefined}
                        data-today={k === today || undefined}
                        data-selected={(!range && k === selected) || undefined}
                        data-ghost={k === ghost || undefined}
                        data-band={inBand || undefined}
                        data-preview={(inBand && previewing) || undefined}
                        data-lo={(inBand && k === lo) || undefined}
                        data-hi={(inBand && k === hi) || undefined}
                        data-end={!!range && (k === rs || k === range.end) ? "" : undefined}
                        data-edge={col === 0 ? "l" : col === 6 ? "r" : undefined}
                        data-weekend={col >= 5 || undefined}
                      >
                        <span>{hidden ? "" : d.getDate()}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </>
        )}
        {level === "month" && (
          <Tiles
            items={Array.from({ length: 12 }, (_, m) => {
              const first = new Date(view.getFullYear(), m, 1);
              const last = new Date(view.getFullYear(), m + 1, 0);
              const allOff = !!disabled && isOff(toKey(first)) && isOff(toKey(last)) && Array.from({ length: last.getDate() }, (_, d) => toKey(addDays(first, d))).every(isOff);
              return {
                key: `${view.getFullYear()}-${m}`,
                label: `${m + 1} 月`,
                current: sameMonth(first, new Date()),
                selected: !!selected && selected.startsWith(toKey(first).slice(0, 7)),
                active: m === view.getMonth(),
                off: allOff,
                pick: (origin: string) => zoom("day", first, origin),
              };
            })}
            onArrow={(n) => onView(addMonths(view, n))}
          />
        )}
        {level === "year" && (
          <Tiles
            items={Array.from({ length: 12 }, (_, i) => {
              const y = Math.floor(view.getFullYear() / 10) * 10 - 1 + i;
              return {
                key: String(y),
                label: String(y),
                current: y === new Date().getFullYear(),
                selected: !!selected && selected.startsWith(String(y)),
                active: y === view.getFullYear(),
                muted: i === 0 || i === 11,
                off: false,
                pick: (origin: string) => zoom("month", new Date(y, view.getMonth(), 1), origin),
              };
            })}
            onArrow={(n) => onView(new Date(view.getFullYear() + n, view.getMonth(), 1))}
          />
        )}
      </div>
    </div>
  );
}

function NavButton({ hidden, label, onClick, children }: { hidden?: boolean; label: string; onClick: () => void; children: ReactNode }) {
  if (hidden) return <span className="size-9 shrink-0" aria-hidden="true" />;
  return (
    <button type="button" onClick={onClick} aria-label={label} className="zl-press flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-wash-2 focus-visible:outline-2 focus-visible:outline-pine">
      {children}
    </button>
  );
}

type Tile = { key: string; label: string; current: boolean; selected: boolean; active: boolean; muted?: boolean; off: boolean; pick: (origin: string) => void };

/** The month and year levels: a 3 × 4 grid; the chosen tile zooms back in from where it sits. */
function Tiles({ items, onArrow }: { items: Tile[]; onArrow: (n: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(() => Math.max(0, items.findIndex((t) => t.active)));
  useEffect(() => {
    ref.current?.querySelectorAll<HTMLElement>("button")[focus]?.focus({ preventScroll: true });
  }, [focus]);
  const originOf = (el: HTMLElement) => {
    const g = ref.current!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return `${r.left + r.width / 2 - g.left}px ${r.top + r.height / 2 - g.top + 30}px`;
  };
  return (
    <div
      ref={ref}
      role="grid"
      className="grid grid-cols-3 gap-1.5 py-1"
      onKeyDown={(e) => {
        const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
        if (!d) return;
        e.preventDefault();
        const n = focus + d;
        if (n < 0 || n >= items.length) return onArrow(d);
        setFocus(n);
      }}
    >
      {items.map((t, i) => (
        <button
          key={t.key}
          type="button"
          role="gridcell"
          tabIndex={i === focus ? 0 : -1}
          disabled={t.off}
          aria-selected={t.selected}
          aria-current={t.current ? "date" : undefined}
          onClick={(e) => t.pick(originOf(e.currentTarget))}
          className="zl-cal-tile"
          data-selected={t.selected || undefined}
          data-current={t.current || undefined}
          data-muted={t.muted || undefined}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
