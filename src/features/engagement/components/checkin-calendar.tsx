"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Leaf, Share2, Snowflake, Sprout, Sun } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import type { CheckinDay, CheckinMonth } from "../service";
import { checkinMonthAction } from "../checkin-actions";
import Link from "next/link";
import { Tooltip } from "@/components/ui/tooltip";
import { useOptionalUser } from "@/components/shell/user-context";
import { ShareDialog } from "@/features/share/components/share-card";
import { gardenCardAction, shareGardenAction } from "@/features/share/actions";
import type { GardenCard } from "@/features/share/types";
import { noteStudy } from "@/features/rewards/signal";

/**
 * 拾光日历: a month of study as a little field. Each day grows a plant as far as that day's study
 * went: a sprout, a grown plant at the daily goal, a flower at twice the goal; a 休息卡 day keeps
 * its place with a card. Days in a row are one ridge of soil (it runs on into the next week when
 * the streak does), and a week with no day missed is lit like a sunny row.
 */

export type Stage = "future" | "pending" | "empty" | "rest" | "sprout" | "grown" | "bloom";

const WEEK = ["一", "二", "三", "四", "五", "六", "日"];
const DOW = ["日", "一", "二", "三", "四", "五", "六"];
const STAGE_NAME: Record<Stage, string> = { future: "", pending: "待拾", empty: "未学习", rest: "休息卡", sprout: "发芽", grown: "达标", bloom: "开花" };

export function stageOf(d: CheckinDay, today: string, goal: number): Stage {
  if (d.day > today) return "future";
  if (d.count >= goal * 2) return "bloom";
  if (d.count >= goal) return "grown";
  if (d.count > 0) return "sprout";
  if (d.day === today) return "pending";
  return d.rest ? "rest" : "empty";
}

export const dateOf = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
};
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
};
function SeasonIcon({ month }: { month: number }) {
  const Icon = month >= 3 && month <= 5 ? Sprout : month >= 6 && month <= 8 ? Sun : month >= 9 && month <= 11 ? Leaf : Snowflake;
  return <Icon className="size-4 text-jade" aria-hidden="true" />;
}

export function describe(d: CheckinDay, stage: Stage, goal: number) {
  const { m, d: day, dow } = dateOf(d.day);
  const head = `${m}月${day}日 周${DOW[dow]}`;
  switch (stage) {
    case "future":
      return `${head} · 还没到`;
    case "pending":
      return `${head} · 今天还没学习，目标 ${goal} 次`;
    case "empty":
      return `${head} · 没有学习`;
    case "rest":
      return `${head} · 用了休息卡，连续没有中断`;
    case "sprout":
      return `${head} · 学习 ${d.count} 次，发芽（目标 ${goal} 次）`;
    case "grown":
      return `${head} · 学习 ${d.count} 次，达标`;
    case "bloom":
      return `${head} · 学习 ${d.count} 次，开花（目标的两倍以上）`;
  }
}

/** Five round petals about a centre (plum and cherry blossoms). */
function Blossom({ cx, cy, r, fill, heart, notch }: { cx: number; cy: number; r: number; fill: string; heart: string; notch?: boolean }) {
  return (
    <g>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} cx={cx} cy={cy - r * 0.95} rx={r * 0.62} ry={notch ? r * 0.78 : r * 0.7} fill={fill} transform={`rotate(${a} ${cx} ${cy})`} />
      ))}
      <circle cx={cx} cy={cy} r={r * 0.42} fill={heart} />
    </g>
  );
}

const BARK = "color-mix(in oklab, var(--hard) 45%, var(--ink-2))";
const PLUM = "#d94c62";
const SAKURA = "#f2a2bd";

/** The grown plant and its bloom, for each kind the shop sells (the house plant is drawn below). */
function KindPlant({ kind, bloom }: { kind: string; bloom: boolean }) {
  if (kind === "bamboo")
    return (
      <>
        <rect x="10.4" y={bloom ? 5 : 6.5} width="2" height={bloom ? 16 : 14.5} rx="1" fill="color-mix(in oklab, var(--jade) 70%, var(--pine))" />
        <rect x="13.8" y="10.5" width="1.6" height="10.5" rx="0.8" fill="var(--jade)" />
        {[10, 14, 18].map((y) => (
          <path key={y} d={`M10.2 ${y}h2.4`} stroke="var(--pine)" strokeWidth="0.8" strokeLinecap="round" />
        ))}
        <path d="M14.6 14h1.2" stroke="var(--pine)" strokeWidth="0.7" strokeLinecap="round" />
        <path d="M12.3 10c2.2-2.3 4.6-2.8 7.2-2.1-2.3 1.9-4.7 2.6-7.2 2.1z" fill="var(--jade)" />
        <path d="M10.5 13.8c-2.1-2-4.5-2.4-7-1.6 2.3 1.8 4.6 2.3 7 1.6z" fill="color-mix(in oklab, var(--jade) 70%, var(--pine))" />
        <path d="M15.2 16.6c1.7-1.6 3.6-1.9 5.6-1.3-1.8 1.4-3.7 1.9-5.6 1.3z" fill="color-mix(in oklab, var(--jade) 85%, white)" />
        {bloom && (
          <>
            <circle cx="19.2" cy="8.6" r="1.3" fill="var(--sun)" />
            <circle cx="3.9" cy="12.9" r="1.1" fill="var(--sun)" />
            <circle cx="20.4" cy="15.8" r="0.9" fill="var(--sun)" />
            <circle cx="18.8" cy="8.2" r="0.4" fill="#fff" />
            <circle cx="3.6" cy="12.6" r="0.35" fill="#fff" />
          </>
        )}
      </>
    );
  if (kind === "plum")
    return (
      <>
        <path d="M12 21v-5.6l-3.2-3.6.5-4.3M12 15.4l3.6-3.4-.4-3.6M15.6 12l2.6-.9" stroke={BARK} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        {bloom ? (
          <>
            <Blossom cx={9.3} cy={7.3} r={2.1} fill={PLUM} heart="var(--sun)" />
            <Blossom cx={15.3} cy={8.2} r={1.9} fill={PLUM} heart="var(--sun)" />
            <Blossom cx={18.4} cy={11.1} r={1.4} fill={PLUM} heart="var(--sun)" />
            <circle cx="8.9" cy="12" r="0.9" fill={PLUM} />
          </>
        ) : (
          <>
            <circle cx="9.3" cy="7.2" r="1.2" fill={PLUM} />
            <circle cx="15.2" cy="8.2" r="1.1" fill={PLUM} />
            <circle cx="18.3" cy="11.1" r="0.9" fill={PLUM} fillOpacity="0.75" />
          </>
        )}
      </>
    );
  if (kind === "sakura")
    return (
      <>
        <path d="M12 21v-6l-3.6-3.8M12 15l3.2-4.2.8-3.2M15.2 10.8l2.8.4" stroke={BARK} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        {bloom ? (
          <>
            <Blossom cx={8} cy={10.3} r={2.2} fill={SAKURA} heart="#e0698f" notch />
            <Blossom cx={16} cy={6.9} r={2.1} fill={SAKURA} heart="#e0698f" notch />
            <Blossom cx={18.6} cy={11.4} r={1.5} fill={SAKURA} heart="#e0698f" notch />
            <ellipse cx="5" cy="16.5" rx="0.9" ry="0.6" fill={SAKURA} transform="rotate(-30 5 16.5)" />
            <ellipse cx="19.5" cy="18" rx="0.8" ry="0.55" fill={SAKURA} transform="rotate(25 19.5 18)" />
          </>
        ) : (
          <>
            <path d="M8.4 11.2c-.4-1.9-1.9-2.9-3.8-2.6.3 1.9 1.9 2.9 3.8 2.6z" fill="var(--jade)" />
            <path d="M16 7.6c.3-1.8 1.8-2.8 3.6-2.5-.3 1.8-1.8 2.8-3.6 2.5z" fill="color-mix(in oklab, var(--jade) 75%, var(--pine))" />
            <circle cx="18.2" cy="11.2" r="1.1" fill={SAKURA} />
            <circle cx="15.6" cy="6.6" r="0.9" fill={SAKURA} fillOpacity="0.8" />
          </>
        )}
      </>
    );
  return null;
}

/**
 * The day's plant, drawn on a 24-unit square standing on its soil. `kind` is what grows (the
 * shop's 修竹, 寒梅, 樱); by default the account's own choice.
 */
export function Plant({ stage, kind: kindProp, className = "size-[26px]" }: { stage: Stage; kind?: string; className?: string }) {
  const user = useOptionalUser();
  const kind = kindProp ?? user?.plantKind ?? "";
  if (stage === "future") return null;
  const soil = <path d="M8.5 21h7" stroke="var(--line-strong)" strokeWidth="1.5" strokeLinecap="round" />;
  const custom = (stage === "grown" || stage === "bloom") && (kind === "bamboo" || kind === "plum" || kind === "sakura");
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      {stage === "empty" && <circle cx="12" cy="19.5" r="1.4" fill="var(--line-strong)" />}
      {stage === "pending" && (
        <>
          <circle cx="12" cy="15" r="5.5" stroke="var(--pine)" strokeOpacity="0.55" strokeWidth="1.4" strokeDasharray="2.2 2.2" />
          <circle cx="12" cy="15" r="1.5" fill="var(--pine)" fillOpacity="0.55" />
        </>
      )}
      {stage === "rest" && (
        <>
          <rect x="6.5" y="8" width="11" height="13" rx="2.6" fill="color-mix(in oklab, var(--jade) 14%, transparent)" stroke="var(--jade)" strokeWidth="1.2" strokeDasharray="2 1.6" />
          <path d="M9.5 17.5c0-3.6 2.3-5.6 5.2-5.8.2 3.3-1.8 5.8-5.2 5.8z" fill="var(--jade)" fillOpacity="0.7" />
          <path d="M9.5 17.5l2.8-2.9" stroke="var(--surface)" strokeWidth="0.9" strokeLinecap="round" />
        </>
      )}
      {stage === "sprout" &&
        (kind === "bamboo" ? (
          <>
            {soil}
            {/* A bamboo shoot breaking the soil. */}
            <path d="M10 21c.4-3.6 1.1-6.4 2-8.6.9 2.2 1.6 5 2 8.6z" fill="color-mix(in oklab, var(--jade) 65%, var(--hard))" />
            <path d="M10.6 18.2h2.8M11.1 15.6h1.8" stroke="color-mix(in oklab, var(--jade) 40%, var(--ink-2))" strokeWidth="0.7" strokeLinecap="round" />
          </>
        ) : (
          <>
            {soil}
            <path d="M12 21v-5.5" stroke="var(--jade)" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M12 16.2c-.5-2.4-2.5-3.7-5-3.3.4 2.4 2.5 3.7 5 3.3z" fill="var(--jade)" />
            <path d="M12 15.4c.5-2.1 2.4-3.3 4.6-3 .4 2.1-2.3 3.3-4.6 3z" fill="color-mix(in oklab, var(--jade) 75%, var(--pine))" />
          </>
        ))}
      {custom && (
        <>
          {soil}
          <KindPlant kind={kind} bloom={stage === "bloom"} />
        </>
      )}
      {!custom && (stage === "grown" || stage === "bloom") && (
        <>
          {soil}
          <path d={stage === "bloom" ? "M12 21V8.5" : "M12 21V6.5"} stroke="var(--pine)" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M12 17.6c-.6-2.7-2.8-4.1-5.6-3.7.4 2.7 2.8 4.1 5.6 3.7z" fill="var(--jade)" />
          <path d="M12 16.6c.6-2.6 2.8-4 5.5-3.6-.4 2.6-2.8 4-5.5 3.6z" fill="color-mix(in oklab, var(--jade) 70%, var(--pine))" />
          {stage === "grown" ? (
            <>
              <path d="M12 12.4c-.5-2.2-2.3-3.3-4.5-3 .3 2.2 2.3 3.3 4.5 3z" fill="color-mix(in oklab, var(--jade) 80%, var(--pine))" />
              <path d="M12 11.2c.4-2 2.1-3.1 4.2-2.8-.4 2-2.1 3.1-4.2 2.8z" fill="var(--pine)" />
            </>
          ) : (
            <g>
              {[0, 72, 144, 216, 288].map((a) => (
                <ellipse key={a} cx="12" cy="4.6" rx="1.7" ry="2.3" fill="var(--sun)" transform={`rotate(${a} 12 6.9)`} />
              ))}
              <circle cx="12" cy="6.9" r="1.5" fill="color-mix(in oklab, var(--sun) 55%, var(--hard))" />
            </g>
          )}
        </>
      )}
    </svg>
  );
}

/** Today's nudge toward the next stage. */
export function todayNote(todayCount: number, goal: number) {
  if (todayCount === 0) return "今天还空着，学一点就会发芽。";
  if (todayCount < goal) return `今天发芽了，再学 ${goal - todayCount} 次长成。`;
  if (todayCount < goal * 2) return `今天已达标，再学 ${goal * 2 - todayCount} 次会开花。`;
  return "今天开花了，好好休息一下吧。";
}

const LADDER: { stage: Stage; label: string }[] = [
  { stage: "empty", label: "未学" },
  { stage: "sprout", label: "发芽" },
  { stage: "grown", label: "达标" },
  { stage: "bloom", label: "开花" },
];

/** How a day's plant grows, with this account's numbers: where each stage starts, this one lit. */
function GrowthLadder({ goal, focus }: { goal: number; focus: Stage }) {
  const need: Record<string, string> = {
    empty: "0 次",
    sprout: goal > 1 ? (goal === 2 ? "1 次" : `1–${goal - 1} 次`) : "—",
    grown: goal === 1 ? "1 次" : `${goal}–${goal * 2 - 1} 次`,
    bloom: `${goal * 2} 次起`,
  };
  const how: Partial<Record<Stage, string>> = {
    sprout: goal > 1 ? `当天学了，但还没到每日目标（${goal} 次）。` : "每日目标是 1 次：学 1 次就直接长成。",
    grown: `当天学习次数达到每日目标（${goal} 次）。`,
    bloom: `当天学到每日目标的两倍（${goal * 2} 次）以上。`,
  };
  return (
    <div className="w-60">
      <p>{how[focus]}</p>
      <ol className="relative mt-2.5 grid grid-cols-4 gap-1" aria-label="成长阶段">
        {/* The stem the stages grow along. */}
        <span className="absolute inset-x-4 top-[26px] h-0.5 rounded-full bg-[color-mix(in_oklab,var(--jade)_30%,var(--heat-0))]" aria-hidden="true" />
        {LADDER.map((l) => (
          <li
            key={l.stage}
            aria-current={l.stage === focus ? "step" : undefined}
            className={clsx("relative flex flex-col items-center rounded-xl px-0.5 pt-1 pb-1.5", l.stage === focus ? "bg-pine-soft ring-1 ring-pine/20" : "opacity-70")}
          >
            <span className="flex size-7 items-end justify-center rounded-full bg-surface">
              <Plant stage={l.stage} className="size-7" />
            </span>
            <span className={clsx("mt-1 text-2xs font-medium", l.stage === focus ? "text-pine" : "text-ink-2")}>{l.label}</span>
            <span className="tabular text-3xs leading-tight text-ink-3">{need[l.stage]}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2.5 text-2xs leading-relaxed text-ink-3">
        题目自评、知识卡片复习、考试作答，每次都算 1 次学习。
        <Link href="/manage/settings" className="ml-1 font-medium text-pine underline-offset-2 hover:underline">
          调整每日目标
        </Link>
      </p>
    </div>
  );
}

/** The legend; each entry explains itself in a tooltip (how to get there, with this account's goal). */
export function CalendarLegend({ goal, rest, className }: { goal: number; rest: boolean; className?: string }) {
  const item = "zl-press flex items-center gap-0.5 rounded-md px-1 py-0.5 whitespace-nowrap underline decoration-dotted decoration-ink-3/40 underline-offset-[3px] outline-none hover:bg-wash-2 hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-pine/40";
  return (
    <ul className={clsx("flex flex-wrap items-center gap-x-1.5 gap-y-1 text-2xs text-ink-3", className)} aria-label="图例" data-tour="calendar-legend">
      {(["sprout", "grown", "bloom"] as const).map((s) => (
        <li key={s}>
          <Tooltip tone="paper" title={STAGE_NAME[s]} icon={<Plant stage={s} className="size-5" />} content={<GrowthLadder goal={goal} focus={s} />}>
            <button type="button" className={item}>
              <Plant stage={s} className="size-4" />
              {STAGE_NAME[s]}
            </button>
          </Tooltip>
        </li>
      ))}
      {rest && (
        <li>
          <Tooltip
            tone="paper"
            title="休息卡"
            icon={<Plant stage="rest" className="size-5" />}
            content={
              <div className="w-56">
                漏学一天时自动用掉 1 张，连续天数不中断（那天不计入天数）。每周一发 1 张，最多存 2 张；也能用积分兑换。
                <Link href="/points" className="mt-1.5 block font-medium text-pine underline-offset-2 hover:underline">
                  去积分商城
                </Link>
              </div>
            }
          >
            <button type="button" className={item}>
              <Plant stage="rest" className="size-4" />
              休息卡
            </button>
          </Tooltip>
        </li>
      )}
      <li>
        <Tooltip
          tone="paper"
          title="连续"
          icon={<span className="h-[5px] w-4 rounded-full bg-[color-mix(in_oklab,var(--jade)_42%,var(--heat-0))]" aria-hidden="true" />}
          content={<div className="w-56">连着学习的日子在底下连成一条田垄，休息卡补上的日子也连着；断一天，垄就断开。一周七天都学了，那一行会亮起暖光。</div>}
        >
          <button type="button" className={item}>
            <span className="mr-0.5 h-[5px] w-4 rounded-full bg-[color-mix(in_oklab,var(--jade)_42%,var(--heat-0))]" aria-hidden="true" />
            连续
          </button>
        </Tooltip>
      </li>
    </ul>
  );
}

export function CheckinCalendar({ initial, today, todayCount, goal: rawGoal, bare }: { initial: CheckinMonth; today: string; todayCount: number; goal: number; /** Without its card (inside a dialog). */ bare?: boolean }) {
  const goal = Math.max(1, rawGoal);
  const thisMonth = today.slice(0, 7);
  const [view, setView] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map([[initial.month, initial]]));
  const seq = useRef(0);
  const cells = useRef<(HTMLDivElement | null)[]>([]);
  const todayIndex = view.days.findIndex((d) => d.day === today);
  const [focus, setFocus] = useState(Math.max(0, todayIndex));
  // 拾光花园: the month as a card to share (asked for when the button is pressed).
  const [garden, setGarden] = useState<{ data: GardenCard; open: boolean } | null>(null);
  const [gardenBusy, setGardenBusy] = useState(false);
  const openGarden = async () => {
    setGardenBusy(true);
    const res = await callAction(() => gardenCardAction(view.month));
    setGardenBusy(false);
    if (!res.ok) return void setError(res.message);
    setGarden({ data: res.data, open: true });
  };

  const go = async (month: string) => {
    setError(null);
    const cached = cache.current.get(month);
    const n = ++seq.current;
    if (cached) {
      setView(cached);
      setFocus(month === thisMonth ? Math.max(0, cached.days.findIndex((d) => d.day === today)) : 0);
      return;
    }
    setLoading(true);
    const res = await callAction(() => checkinMonthAction(month));
    if (n !== seq.current) return;
    setLoading(false);
    if (!res.ok) return void setError(res.message);
    cache.current.set(month, res.data);
    setView(res.data);
    setFocus(month === thisMonth ? Math.max(0, res.data.days.findIndex((d) => d.day === today)) : 0);
  };

  const { y, m } = dateOf(`${view.month}-01`);
  const first = view.firstMonth && view.firstMonth < thisMonth ? view.firstMonth : thisMonth;
  const canPrev = view.month > first;
  const canNext = view.month < thisMonth;

  const stages = view.days.map((d) => stageOf(d, today, goal));
  // Days in a row (study, or a card bridging it) make one ridge; a lone day stays a plant.
  const inRun = view.days.map((d, i) => stages[i] !== "future" && stages[i] !== "pending" && (d.count > 0 || !!d.rest));
  const runLength: number[] = Array(view.days.length).fill(0);
  for (let i = 0; i < view.days.length; ) {
    if (!inRun[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < view.days.length && inRun[j + 1]) j++;
    for (let k = i; k <= j; k++) runLength[k] = j - i + 1;
    i = j + 1;
  }
  const pad = (dateOf(view.days[0].day).dow + 6) % 7;
  const rows: number[][] = [];
  for (let start = -pad; start < view.days.length; start += 7) rows.push(Array.from({ length: 7 }, (_, c) => start + c));

  // The month in figures (bridged by cards, as streaks are).
  let best = 0;
  let run = 0;
  view.days.forEach((d, i) => {
    if (stages[i] === "future" || stages[i] === "pending") return;
    if (d.count > 0) best = Math.max(best, ++run);
    else if (!d.rest) run = 0;
  });
  const picked = view.days.filter((d, i) => d.count > 0 && stages[i] !== "future").length;
  const reached = stages.filter((s) => s === "grown" || s === "bloom").length;
  const bloomed = stages.filter((s) => s === "bloom").length;
  const rested = stages.filter((s) => s === "rest").length;

  const note =
    view.month !== thisMonth
      ? picked
        ? `这个月拾得 ${picked} 天${bloomed ? `，其中 ${bloomed} 天开了花` : ""}。`
        : "这个月没有留下学习记录。"
      : todayNote(todayCount, goal);

  const move = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    let next = step !== undefined ? focus + step : e.key === "Home" ? focus - ((focus + pad) % 7) : e.key === "End" ? focus + 6 - ((focus + pad) % 7) : null;
    if (next === null) return;
    e.preventDefault();
    next = Math.min(view.days.length - 1, Math.max(0, next));
    setFocus(next);
    cells.current[next]?.focus();
  };

  return (
    <div className={clsx("relative", !bare && "overflow-hidden rounded-card border border-line bg-surface p-4 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] sm:p-5")}>
      <div className="flex items-center gap-2">
        <SeasonIcon month={m} />
        <h3 className="tabular min-w-0 flex-1 truncate font-semibold" aria-live="polite">
          {y}年{m}月
        </h3>
        {view.month !== thisMonth && (
          <Button size="sm" variant="soft" className="h-8! px-2.5! text-xs!" onClick={() => void go(thisMonth)}>
            本月
          </Button>
        )}
        {picked > 0 && (
          <Tooltip content="把这个月做成拾光花园卡片分享" describes={false} touch={false}>
            <Button size="sm" className="h-8! w-8! px-0!" loading={gardenBusy} onClick={() => void openGarden()} aria-label="分享这个月的拾光花园" data-tour="garden-share">
              {!gardenBusy && <Share2 className="size-3.5" aria-hidden="true" />}
            </Button>
          </Tooltip>
        )}
        <Button size="sm" className="h-8! w-8! px-0!" disabled={!canPrev || loading} onClick={() => void go(shiftMonth(view.month, -1))} aria-label="上个月">
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Button>
        <Button size="sm" className="h-8! w-8! px-0!" disabled={!canNext || loading} onClick={() => void go(shiftMonth(view.month, 1))} aria-label="下个月">
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <dl className="mt-3 grid grid-cols-3 divide-x divide-line rounded-xl bg-wash-2/60 py-2 text-center">
        {[
          { label: "拾得", value: picked },
          { label: "达标", value: reached },
          { label: "最长连续", value: best },
        ].map((s) => (
          <div key={s.label} className="flex min-w-0 flex-col-reverse px-1">
            <dt className="truncate text-2xs text-ink-3">{s.label}</dt>
            <dd className="tabular font-display text-base leading-tight font-medium">
              {s.value}
              <span className="ml-0.5 text-2xs font-normal text-ink-3">天</span>
            </dd>
          </div>
        ))}
      </dl>

      <div className={clsx("mt-3 transition-opacity duration-150", loading && "opacity-50")} aria-busy={loading || undefined}>
        <div className="grid grid-cols-7 pb-1 text-center text-2xs text-ink-3" aria-hidden="true">
          {WEEK.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div
          role="grid"
          aria-label={`${y}年${m}月 拾光日历`}
          aria-readonly="true"
          className="space-y-0.5"
          onKeyDown={move}
        >
          {rows.map((row, r) => {
            const days = row.filter((i) => i >= 0 && i < view.days.length);
            const fullWeek = days.length === 7 && days.every((i) => view.days[i].count > 0 && stages[i] !== "future");
            // Ridge pieces in this row: runs of two or more days, cut at the row's edges.
            const ridges: { a: number; b: number; fromBefore: boolean; onAfter: boolean }[] = [];
            for (let c = 0; c < 7; c++) {
              const i = row[c];
              if (i < 0 || i >= view.days.length || runLength[i] < 2) continue;
              let e = c;
              while (e + 1 < 7 && row[e + 1] < view.days.length && runLength[row[e + 1]] >= 2 && inRun[row[e + 1]] && row[e + 1] === row[e] + 1) e++;
              ridges.push({ a: c, b: e, fromBefore: c === 0 && i > 0 && runLength[i - 1] >= 2, onAfter: e === 6 && row[e] + 1 < view.days.length && runLength[row[e] + 1] >= 2 });
              c = e;
            }
            return (
              <div key={r} role="row" className="relative grid grid-cols-7">
                {fullWeek && (
                  <>
                    <span className="absolute inset-0 rounded-xl bg-[linear-gradient(90deg,color-mix(in_oklab,var(--sun-soft)_70%,transparent),var(--sun-soft),color-mix(in_oklab,var(--sun-soft)_70%,transparent))]" aria-hidden="true" />
                    <span className="zl-glint absolute -top-0.5 right-0.5 text-2xs text-sun" aria-hidden="true">
                      ✦
                    </span>
                  </>
                )}
                {ridges.map((g) => (
                  <span
                    key={g.a}
                    className={clsx(
                      "animate-ridge absolute bottom-1 h-[5px] bg-[linear-gradient(90deg,color-mix(in_oklab,var(--jade)_34%,var(--heat-0)),color-mix(in_oklab,var(--jade)_48%,var(--heat-0)))]",
                      !g.fromBefore && "rounded-l-full",
                      !g.onAfter && "rounded-r-full",
                    )}
                    style={{
                      left: g.fromBefore ? 0 : `calc(${(g.a / 7) * 100}% + 7px)`,
                      right: g.onAfter ? 0 : `calc(${((6 - g.b) / 7) * 100}% + 7px)`,
                      animationDelay: `${r * 60}ms`,
                    }}
                    aria-hidden="true"
                  />
                ))}
                {row.map((i, c) => {
                  if (i < 0 || i >= view.days.length) return <span key={`pad-${c}`} role="gridcell" aria-hidden="true" />;
                  const d = view.days[i];
                  const stage = stages[i];
                  const isToday = d.day === today;
                  return (
                    <Tooltip key={d.day} content={describe(d, stage, goal)} describes={false} delay={240}>
                    <div
                      ref={(el) => {
                        cells.current[i] = el;
                      }}
                      role="gridcell"
                      tabIndex={i === focus ? 0 : -1}
                      aria-label={describe(d, stage, goal)}
                      aria-current={isToday ? "date" : undefined}
                      onFocus={() => setFocus(i)}
                      className={clsx(
                        "relative flex h-11 flex-col items-center rounded-xl outline-none hover:bg-wash-2/70 focus-visible:ring-2 focus-visible:ring-pine/50",
                        isToday && "bg-pine-soft/60 ring-1 ring-pine/30",
                      )}
                    >
                      <span
                        className={clsx(
                          "tabular mt-1 text-2xs leading-none",
                          isToday ? "font-semibold text-pine" : stage === "future" ? "text-ink-3/45" : "text-ink-3",
                        )}
                      >
                        {dateOf(d.day).d}
                      </span>
                      <span key={`${view.month}-${stage}`} className="animate-plant absolute bottom-1" style={{ animationDelay: `${Math.min(i * 14, 420)}ms` }}>
                        <Plant stage={stage} className="size-6" />
                      </span>
                    </div>
                    </Tooltip>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {error && <p className="mt-3 text-xs text-again">{error}</p>}
      <p className="mt-3 text-xs leading-relaxed text-ink-2">{note}</p>
      <CalendarLegend goal={goal} rest={rested > 0} className="mt-2 -ml-1" />
      {garden && (
        <ShareDialog
          open={garden.open}
          onClose={() => setGarden({ ...garden, open: false })}
          data={garden.data}
          title="拾光花园"
          share={async () => {
            const res = await shareGardenAction(garden.data.month);
            if (res.ok) noteStudy();
            return res;
          }}
        />
      )}
    </div>
  );
}
