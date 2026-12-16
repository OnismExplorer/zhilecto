"use client";

import { clsx } from "clsx";
import { Flame, Maximize2 } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import type { CheckinDay, CheckinMonth } from "../service";
import { CalendarLegend, CheckinCalendar, Plant, dateOf, describe, stageOf, todayNote } from "./checkin-calendar";

const DOW = ["日", "一", "二", "三", "四", "五", "六"];

/**
 * How many of the recent days show at the strip's width (today first, going back): five on the
 * narrowest phones, a week on most, ten, then a fortnight on wide single-column screens.
 */
function shownFrom(back: number) {
  if (back < 5) return "flex";
  if (back < 7) return "hidden @2xs/strip:flex";
  if (back < 10) return "hidden @md/strip:flex";
  return "hidden @xl/strip:flex";
}

/**
 * 拾光日历 as a small widget for single-column screens: the last days as a strip of plants on
 * their ridge (as many as fit), this month's tally and today's nudge. Tapping it opens the whole
 * calendar in a dialog (a sheet on phones), so the page stays short.
 */
export function CheckinStrip({
  recent,
  month,
  today,
  todayCount,
  goal: rawGoal,
  streak,
}: {
  /** The last days, oldest first, ending today (up to 14). */
  recent: CheckinDay[];
  month: CheckinMonth;
  today: string;
  todayCount: number;
  goal: number;
  streak: number;
}) {
  const goal = Math.max(1, rawGoal);
  const [open, setOpen] = useState(false);
  const days = recent.slice(-14);
  const stages = days.map((d) => stageOf(d, today, goal));
  const inRun = days.map((d, i) => stages[i] !== "pending" && (d.count > 0 || !!d.rest));
  const picked = month.days.filter((d) => d.count > 0 && d.day <= today).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`拾光日历：本月拾得 ${picked} 天，连续 ${streak} 天。打开完整日历`}
        className="zl-press zl-breathe group relative block w-full overflow-hidden rounded-card border border-line bg-surface p-4 text-left shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-pine/50"
      >
        <span className="flex items-center gap-2 text-xs text-ink-3">
          <span className="tabular">
            本月拾得 <b className="font-display text-sm font-medium text-ink">{picked}</b> 天
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular flex items-center gap-0.5">
            <Flame className={clsx("size-3.5", streak ? "text-hard" : "text-ink-3")} aria-hidden="true" />
            连续 <b className="font-display text-sm font-medium text-ink">{streak}</b> 天
          </span>
          <span className="ml-auto flex items-center gap-1 rounded-full bg-wash-2 px-2 py-1 text-2xs font-medium text-ink-2 transition-colors group-hover:bg-pine-soft group-hover:text-pine">
            完整日历
            <Maximize2 className="size-3" aria-hidden="true" />
          </span>
        </span>

        <span className="@container/strip mt-3 block" aria-hidden="true">
          <span className="flex">
            {days.map((d, i) => {
              const back = days.length - 1 - i;
              const isToday = d.day === today;
              const { d: date, dow } = dateOf(d.day);
              return (
                <span key={d.day} className={clsx("relative min-w-0 flex-1 flex-col items-center", shownFrom(back))}>
                  {/* The ridge: half a segment towards each neighbour in the same run. */}
                  {inRun[i] && i > 0 && inRun[i - 1] && <span className="absolute bottom-[22px] left-0 h-[5px] w-1/2 bg-[color-mix(in_oklab,var(--jade)_40%,var(--heat-0))]" />}
                  {inRun[i] && i < days.length - 1 && inRun[i + 1] && <span className="absolute right-0 bottom-[22px] h-[5px] w-1/2 bg-[color-mix(in_oklab,var(--jade)_40%,var(--heat-0))]" />}
                  <span className={clsx("relative mx-auto flex w-full max-w-11 flex-col items-center rounded-xl pt-1 pb-1.5", isToday && "bg-pine-soft/70 ring-1 ring-pine/25")}>
                    <span className={clsx("text-2xs leading-none", isToday ? "font-semibold text-pine" : "text-ink-3")}>{isToday ? "今" : DOW[dow]}</span>
                    <span className="animate-plant mt-1 flex h-7 items-end" style={{ animationDelay: `${Math.min(i * 30, 400)}ms` }}>
                      <Plant stage={stages[i]} className="size-7" />
                    </span>
                    <span className={clsx("tabular mt-1.5 text-2xs leading-none", isToday ? "font-semibold text-pine" : "text-ink-3")}>{date}</span>
                  </span>
                </span>
              );
            })}
          </span>
        </span>
        <span className="mt-3 block truncate text-xs text-ink-2">{todayNote(todayCount, goal)}</span>
      </button>
      {/* What each plant means, for screen readers too (the strip itself is one button). */}
      <span className="sr-only">{days.map((d, i) => describe(d, stages[i], goal)).join("；")}</span>
      <CalendarLegend goal={goal} rest={days.some((d) => d.rest)} className="mt-2" />

      <Dialog open={open} onClose={() => setOpen(false)} title="拾光日历" description="每天学到哪一步，就长成哪一株。" size="sm">
        <CheckinCalendar initial={month} today={today} todayCount={todayCount} goal={goal} bare />
      </Dialog>
    </>
  );
}
