"use client";

import { clsx } from "clsx";
import { Flame, Leaf } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarGrid, calendarWeeks } from "@/components/ui/calendar-grid";
import { Tooltip } from "@/components/ui/tooltip";
import { Disclosure } from "@/components/ui/disclosure";
import { curve, prefersReducedMotion } from "@/lib/motion/spring";
import { scrollArea } from "@/components/ui/scroll-area";
import { describe, stageOf, type Stage } from "./checkin-calendar";

/** Animates a number from 0 with the "smooth" spring (instant with reduced motion). */
export function useSpringNumber(target: number) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) {
      const t = setTimeout(() => setV(target), 0);
      return () => clearTimeout(t);
    }
    const { duration } = curve("smooth");
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / (duration * 1.4));
      // Critically damped approach, matching the house spring.
      setV(target * (1 - Math.exp(-6 * p) * (1 + 6 * p)));
      if (p < 1) raf = requestAnimationFrame(tick);
      else setV(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

/** Today's progress toward the daily goal. */
export function GoalRing({ today, goal, size = 112 }: { today: number; goal: number; size?: number }) {
  const ratio = Math.min(1, today / Math.max(1, goal));
  const shown = useSpringNumber(ratio);
  const count = useSpringNumber(today);
  const done = today >= goal;
  const r = 44;
  const c = 2 * Math.PI * r;
  const id = useId().replace(/:/g, "");
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`今日 ${today} / ${goal}${done ? "，已达标" : ""}`}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <defs>
          {/* Fresh growth to deep pine along the arc; gold once the day's goal is reached. */}
          <linearGradient id={`ring${id}`} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor={done ? "var(--sun)" : "var(--jade)"} />
            <stop offset="1" stopColor={done ? "var(--jade)" : "var(--pine)"} />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--wash-2)" strokeWidth="7" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={`url(#ring${id})`} strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - shown)} />
      </svg>
      {done && (
        <>
          {/* The ring closes: a ring of light opens from it once, as the glass brims over on a phone. */}
          <span className="zl-ring-burst pointer-events-none absolute inset-0 rounded-full" aria-hidden="true" />
          <div className="absolute inset-1.5 animate-pop rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--sun)_16%,transparent),transparent_70%)]" aria-hidden="true" />
          <span className="zl-glint -top-0.5 right-0.5 text-2xs" aria-hidden="true">✦</span>
          <span className="zl-glint bottom-1 -left-1 text-3xs" style={{ ["--d" as string]: "1.1s" }} aria-hidden="true">✦</span>
          <span className="zl-glint top-3 -left-1.5 text-3xs" style={{ ["--d" as string]: "1.9s", color: "var(--jade)" }} aria-hidden="true">✦</span>
        </>
      )}
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display tabular text-title leading-none font-medium">{Math.round(count)}</span>
        <span className="tabular mt-1 text-2xs text-ink-3">/ {goal}</span>
      </div>
    </div>
  );
}

/**
 * The day's goal reached: the first time today's page shows it, a handful of leaves drift down
 * across the screen (about three seconds, once a day per device; nothing with reduced motion).
 */
export function GoalCelebration({ done, day }: { done: boolean; day: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!done || prefersReducedMotion()) return;
    const key = "zl:goal-celebrated";
    const read = () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null; // storage unavailable: celebrate anyway
      }
    };
    if (read() === day) return;
    // Marked as celebrated only once it actually starts (an effect that is set up and torn down
    // at once must not use up the day's celebration).
    const start = setTimeout(() => {
      try {
        localStorage.setItem(key, day);
      } catch {
        /* storage unavailable */
      }
      setOn(true);
    }, 400);
    const stop = setTimeout(() => setOn(false), 4200);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, [done, day]);
  if (!on) return null;
  const colors = ["var(--jade)", "var(--sun)", "var(--pine)", "var(--good)"];
  return (
    <div className="pointer-events-none fixed inset-0 z-90 overflow-hidden" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <span
          key={i}
          className="zl-leaf absolute -top-8"
          style={{
            left: `${(i * 37) % 100}%`,
            color: colors[i % colors.length],
            ["--d" as string]: `${(i % 6) * 0.18}s`,
            ["--t" as string]: `${2.6 + (i % 4) * 0.35}s`,
            ["--x" as string]: `${i % 2 ? 60 : -60}px`,
            ["--r" as string]: `${i % 3 ? 220 : -260}deg`,
          }}
        >
          <Leaf className="size-4" fill="currentColor" fillOpacity={0.3} style={{ transform: `scale(${0.8 + (i % 3) * 0.25})` }} />
        </span>
      ))}
    </div>
  );
}

export function StreakBadge({ streak, includesToday, best, restCards }: { streak: number; includesToday: boolean; best: number; restCards?: number }) {
  const n = useSpringNumber(streak);
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={clsx("relative flex size-10 items-center justify-center rounded-2xl", streak ? "bg-[linear-gradient(160deg,var(--sun-soft),var(--hard-soft))] text-hard shadow-[inset_0_1px_0_var(--edge-light),var(--glow-sun)]" : "border border-line bg-surface text-ink-3 shadow-[inset_0_1px_0_var(--edge-light)]")}
        aria-hidden="true"
      >
        <Flame className={clsx("size-5", streak > 0 && "zl-flame")} />
      </span>
      <div>
        <div className="tabular text-lg leading-tight font-semibold">
          {Math.round(n)} <span className="text-sm font-normal text-ink-3">天连续</span>
        </div>
        <div className="text-xs text-ink-3">
          {streak === 0 ? "今天学一点，开始新的连续纪录" : includesToday ? `最长 ${best} 天` : "今天还没学习，继续保持连续"}
        </div>
      </div>
      {restCards !== undefined && <RestCards n={restCards} />}
    </div>
  );
}

/**
 * 休息卡 in hand: a leaf per card. One comes every Monday (up to two); a missed day is covered
 * by one automatically so the streak goes on.
 */
export function RestCards({ n }: { n: number }) {
  return (
    <Tooltip
      tone="paper"
      title={`休息卡 ${n} 张`}
      icon={<Leaf className="size-4 text-jade" aria-hidden="true" />}
      content={
        <div className="w-56">
          漏学一天时自动用掉 1 张，连续天数不中断（那天不计入天数）。每周一发放 1 张，最多存 2 张；也能在积分商城兑换。
          <Link href="/points" className="mt-1.5 block font-medium text-pine underline-offset-2 hover:underline">
            去积分商城
          </Link>
        </div>
      }
    >
      <button
        type="button"
        className="zl-press ml-1 flex h-7 items-center gap-1 self-start whitespace-nowrap rounded-full border border-line bg-surface px-2.5 text-2xs font-medium text-ink-2 shadow-[inset_0_1px_0_var(--edge-light)] outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-pine/40"
      >
        <span className="flex -space-x-1" aria-hidden="true">
          {Array.from({ length: Math.max(1, n) }, (_, i) => (
            <Leaf key={i} className={clsx("size-3.5", n ? "text-jade" : "text-ink-3/50")} style={{ transform: `rotate(${i * 18 - 8}deg)` }} />
          ))}
        </span>
        休息卡 {n}
      </button>
    </Tooltip>
  );
}

/** A day without study is still a cell: a hairline edge keeps it apart from the card behind it. */
const EMPTY_EDGE = "inset 0 0 0 1px rgb(var(--shade) / 0.07)";
/** A day covered by a 休息卡: a pale jade wash with a jade ring, between "none" and "some". */
const REST_FILL = "repeating-linear-gradient(135deg, color-mix(in oklab, var(--jade) 22%, transparent) 0 2px, transparent 2px 4px), var(--heat-0)";
const REST_EDGE = "inset 0 0 0 1px color-mix(in oklab, var(--jade) 55%, transparent)";

/**
 * Each day's cell in the 拾光日历's words: 发芽 a pale shoot green, 达标 the full green, 开花 the
 * green with a gold flower in it (a shape as well as a colour), 休息卡 hatched, today still open
 * a dashed ring.
 */
const CELL: Record<Exclude<Stage, "future">, { background: string; boxShadow?: string }> = {
  empty: { background: "var(--heat-0)", boxShadow: EMPTY_EDGE },
  pending: { background: "var(--heat-0)", boxShadow: "inset 0 0 0 1px color-mix(in oklab, var(--pine) 55%, transparent)" },
  rest: { background: REST_FILL, boxShadow: REST_EDGE },
  sprout: { background: "color-mix(in oklab, var(--jade) 38%, var(--heat-0))" },
  grown: { background: "color-mix(in oklab, var(--jade) 72%, var(--pine))" },
  bloom: { background: "radial-gradient(circle, var(--sun) 0 30%, color-mix(in oklab, var(--sun) 40%, transparent) 34%, transparent 46%), color-mix(in oklab, var(--jade) 72%, var(--pine))" },
};

/**
 * Activity heatmap, in the 拾光日历's language: one column per week (Monday first), each day a
 * cell by how far it grew (发芽, 达标, 开花), 休息卡 days hatched, and a gold line under a sunny week.
 */
export function Heatmap({ days, goal: rawGoal }: { days: { day: string; count: number; rest?: boolean }[]; goal: number }) {
  const goal = Math.max(1, rawGoal);
  const today = days.at(-1)?.day ?? "";
  const weeks = useMemo(() => calendarWeeks(days), [days]);
  const total = days.reduce((s, d) => s + d.count, 0);
  const sunny = weeks.filter((w) => w.length === 7 && w.every((c) => c && c.count > 0)).length;
  const legend: { stage: Exclude<Stage, "future" | "pending">; label: string }[] = [
    { stage: "empty", label: "未学" },
    { stage: "sprout", label: "发芽" },
    { stage: "grown", label: "达标" },
    { stage: "bloom", label: "开花" },
  ];
  return (
    <div>
      <CalendarGrid
        weeks={weeks}
        cell={(c) => {
          const stage = stageOf(c, today, goal);
          return stage === "future" ? null : CELL[stage];
        }}
        describe={(c) => describe(c, stageOf(c, today, goal), goal)}
        // A sunny week: every day of it studied.
        foot={(w) => <span className={clsx("mx-px h-[3px] rounded-full", w.length === 7 && w.every((c) => c && c.count > 0) ? "bg-sun" : "bg-transparent")} aria-hidden="true" />}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-2xs text-ink-3">
        <span className="tabular">
          近 {Math.round(days.length / 7)} 周共 {total} 次学习{sunny ? ` · ${sunny} 个晴朗周` : ""}
        </span>
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1" aria-label="图例">
          {legend.map((l) => (
            <span key={l.stage} className="flex items-center gap-1 whitespace-nowrap">
              <span className="size-[11px] rounded-sm" style={CELL[l.stage]} />
              {l.label}
            </span>
          ))}
          {days.some((d) => d.rest) && (
            <span className="flex items-center gap-1 whitespace-nowrap">
              <span className="size-[11px] rounded-sm" style={CELL.rest} />
              休息卡
            </span>
          )}
          <span className="flex items-center gap-1 whitespace-nowrap">
            <span className="h-[3px] w-3 rounded-full bg-sun" />
            晴朗一周
          </span>
        </span>
      </div>
      <Disclosure className="mt-2 text-xs" summaryClassName="text-ink-3" summary={<>以表格查看</>}>
        <div className={clsx("max-h-48", scrollArea())}>
          <table className="tabular w-full text-left text-xs">
            <thead className="text-ink-3">
              <tr>
                <th className="py-1 font-normal">日期</th>
                <th className="py-1 font-normal">学习次数</th>
              </tr>
            </thead>
            <tbody>
              {days
                .filter((d) => d.count > 0)
                .reverse()
                .map((d) => (
                  <tr key={d.day} className="border-t border-line">
                    <td className="py-1">{d.day}</td>
                    <td className="py-1">{d.count}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    </div>
  );
}
