"use client";

import { clsx } from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Portal } from "./overlay";
import { scrollArea } from "./scroll-area";

const WEEKDAY = ["一", "", "三", "", "五", "", "日"];

/**
 * A cell's tooltip, outside the scrolling grid (which would clip it at the edges): the house
 * tooltip's look (see Tooltip), above the cell or below it near the top, its arrow on the cell.
 */
function CellTip({ rect, text }: { rect: DOMRect; text: string }) {
  const tip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const margin = 8;
    const gap = 10;
    const below = rect.top - height - gap < margin;
    const cx = rect.left + rect.width / 2;
    const left = Math.min(window.innerWidth - width - margin, Math.max(margin, cx - width / 2));
    el.style.left = `${left}px`;
    el.style.top = `${below ? rect.bottom + gap : rect.top - height - gap}px`;
    el.style.setProperty("--arrow-x", `${Math.max(12, Math.min(cx - left, width - 12))}px`);
    el.dataset.side = below ? "bottom" : "top";
    el.style.visibility = "visible";
  }, [rect, text]);
  return (
    <Portal>
      <div
        ref={tip}
        role="tooltip"
        data-tone="ink"
        data-state="open"
        data-instant=""
        className="zl-tip pointer-events-none invisible fixed top-0 left-0 z-[90] w-max max-w-[min(18rem,calc(100vw-1rem))] rounded-lg bg-ink px-2.5 py-1.5 text-xs leading-relaxed text-paper"
      >
        {text}
        <span className="zl-tip-arrow" aria-hidden="true" />
      </div>
    </Portal>
  );
}

type Week<D> = (D | null)[];

/** Consecutive days as weeks from Monday; the first is padded with nulls. */
export function calendarWeeks<D extends { day: string }>(days: D[]): Week<D>[] {
  if (!days.length) return [];
  const pad = (new Date(`${days[0].day}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: Week<D> = [...Array<null>(pad).fill(null), ...days];
  const out: Week<D>[] = [];
  for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
  return out;
}

/** A calendar heat map: one column per week, one cell per day, with a tooltip over each. */
export function CalendarGrid<D extends { day: string }>({
  weeks,
  cell,
  describe,
  foot,
}: {
  weeks: Week<D>[];
  /** The cell's look; null leaves the place empty. */
  cell: (d: D) => CSSProperties | null;
  describe: (d: D) => string;
  /** Under each week. */
  foot?: (week: Week<D>) => ReactNode;
}) {
  const [hover, setHover] = useState<{ text: string; rect: DOMRect } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // Narrow screens show the most recent weeks first.
  useEffect(() => {
    if (wrap.current) wrap.current.scrollLeft = wrap.current.scrollWidth;
  }, []);
  const monthLabel = (w: Week<D>, i: number) => {
    const d = w.find((c) => c)?.day;
    if (!d) return "";
    const m = Number(d.slice(5, 7));
    const prev = weeks[i - 1]?.find((c) => c)?.day;
    return !prev || Number(prev.slice(5, 7)) !== m ? `${m}月` : "";
  };
  return (
    <div ref={wrap} className={clsx("relative -mx-1 px-1 pt-0.5 pb-1.5", scrollArea("x"))} onPointerLeave={() => setHover(null)} onScroll={() => setHover(null)}>
      {/* Cells are 13px where the weeks scroll and grow (to 20px) where the card has room. */}
      <div className="flex w-max min-w-full gap-[3px]">
        <div className={clsx("mt-[19px] mr-1 grid shrink-0 grid-rows-7 gap-[3px] text-3xs text-ink-3", foot && "mb-1.5")}>
          {WEEKDAY.map((w, i) => (
            <span key={i} className="flex items-center leading-none">
              {w}
            </span>
          ))}
        </div>
        {weeks.map((w, i) => (
          <div key={i} className="flex max-w-5 min-w-[13px] flex-1 flex-col gap-[3px]">
            <span className="h-4 w-0 text-3xs whitespace-nowrap text-ink-3">{monthLabel(w, i)}</span>
            {w.map((c, j) => {
              const look = c && cell(c);
              if (!look) return <span key={c?.day ?? `pad-${j}`} className="aspect-square w-full" />;
              return (
                <span
                  key={c.day}
                  className="aspect-square w-full rounded-sm transition-transform duration-150 hover:scale-125"
                  style={{ ...look, animation: `zl-fade 300ms ease-out ${Math.min(i * 12, 600)}ms both` }}
                  onPointerEnter={(e) => setHover({ text: describe(c), rect: e.currentTarget.getBoundingClientRect() })}
                />
              );
            })}
            {foot?.(w)}
          </div>
        ))}
      </div>
      {hover && <CellTip rect={hover.rect} text={hover.text} />}
    </div>
  );
}
