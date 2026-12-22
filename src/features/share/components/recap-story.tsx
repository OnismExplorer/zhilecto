"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Flame, Share2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { WatercolorBloom } from "@/components/ui/nature";
import { useStepDirection } from "@/components/ui/swap";
import { prefersReducedMotion } from "@/lib/motion/spring";
import { useSwipeNav } from "@/lib/motion/swipe";
import { shareRecapAction } from "../actions";
import { partOfDay, periodName, shortDay } from "../recap-text";
import { RecapMonthNav } from "./recap-month-nav";
import type { RecapCard } from "../types";
import { ShareDialog } from "./share-card";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

/** A figure that counts up from zero when its page opens (shown as is without motion or script). */
function CountUp({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || value < 2) return;
    const start = performance.now();
    const duration = Math.min(1400, 500 + value * 4);
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      el.textContent = String(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    el.textContent = "0";
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      el.textContent = String(value);
    };
  }, [value]);
  return (
    <span ref={ref} className={clsx("tabular", className)}>
      {value}
    </span>
  );
}

/** Staggered entrance for the parts of a page. */
const rise = (i: number): CSSProperties => ({ ["--i" as string]: i });

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="animate-reveal text-meta font-medium tracking-[0.14em] text-pine" style={rise(0)}>
      {children}
    </p>
  );
}

/** A month as a calendar (Monday first): each studied day a square, darker for more, popping in day by day. */
function MonthCalendar({ d }: { d: RecapCard }) {
  const [y, m] = d.key.split("-").map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const max = Math.max(...d.series, 1);
  const lastCounted = d.ongoing ? Number(d.to.slice(8, 10)) : d.series.length;
  return (
    <div className="animate-reveal mt-8" style={rise(2)} role="img" aria-label={d.series.map((n, i) => `${m} 月 ${i + 1} 日 ${n} 次`).join("，")}>
      <div className="grid grid-cols-7 gap-1.5 text-center text-2xs text-ink-3">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-1.5">
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {d.series.map((n, i) => {
          const level = n ? Math.ceil((n / max) * 4) : 0;
          return (
            <span
              key={i}
              className={clsx("zl-recap-cell aspect-square rounded-md", i >= lastCounted && "opacity-40")}
              data-level={level}
              style={{ animationDelay: `${180 + i * 18}ms` }}
              title={`${m}.${i + 1} · ${n} 次`}
            />
          );
        })}
      </div>
    </div>
  );
}

/** A year as twelve columns growing from the baseline one after another. */
function YearColumns({ d }: { d: RecapCard }) {
  const max = Math.max(...d.series, 1);
  return (
    <div className="animate-reveal mt-8" style={rise(2)} role="img" aria-label={d.series.map((n, i) => `${i + 1} 月 ${n} 次`).join("，")}>
      <div className="flex h-44 items-end gap-1.5">
        {d.series.map((n, i) => (
          <span key={i} className="flex h-full flex-1 flex-col justify-end">
            <span
              className={clsx("zl-recap-bar w-full rounded-t-md", n ? "bg-gradient-to-t from-pine to-jade" : "bg-paper-2")}
              style={{ height: n ? `${Math.max(6, (n / max) * 100)}%` : "4px", animationDelay: `${200 + i * 60}ms` }}
            />
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5 text-center text-2xs text-ink-3">
        {d.series.map((_, i) => (
          <span key={i} className="flex-1">
            {i + 1}
          </span>
        ))}
      </div>
    </div>
  );
}

type Page = { key: string; body: ReactNode };

function pages(d: RecapCard, thisYear: string, share: () => void, periods: { months: string[]; years: string[] }): Page[] {
  const name = periodName(d, thisYear);
  const span = d.period === "month" ? "这个月" : "这一年";
  const list: Page[] = [
    {
      key: "intro",
      body: (
        <>
          <Eyebrow>学习回顾{d.ongoing && " · 至今"}</Eyebrow>
          <h1 className="animate-reveal mt-4 font-display text-[clamp(2.75rem,12vw,4.5rem)] leading-[1.05] font-medium tracking-tight" style={rise(1)}>
            {d.name} 的
            <br />
            <span className="text-pine">{name}</span>
          </h1>
          <p className="animate-reveal mt-6 text-body text-ink-2" style={rise(2)}>
            {d.days} 天里，你学习了 {d.activeDays} 天。
          </p>
          <p className="animate-reveal mt-16 flex items-center gap-1 text-sm text-ink-3" style={rise(4)}>
            点一下或向左滑，继续
            <ChevronRight className="zl-recap-nudge size-4" aria-hidden="true" />
          </p>
        </>
      ),
    },
    {
      key: "total",
      body: (
        <>
          <Eyebrow>{span}一共</Eyebrow>
          <p className="animate-reveal mt-4 flex items-baseline gap-3" style={rise(1)}>
            <CountUp value={d.total} className="font-display text-[clamp(5rem,26vw,8.5rem)] leading-none font-medium text-pine" />
            <span className="text-title font-medium text-ink-2">次学习</span>
          </p>
          <ul className="mt-10 space-y-3 text-body text-ink-2">
            <li className="animate-reveal" style={rise(3)}>
              练了 <strong className="font-display text-title font-medium text-ink">{d.questions}</strong> 道题，<strong className="font-display text-title font-medium text-ink">{d.familiar}</strong> 次答到「熟悉」
            </li>
            {d.added > 0 && (
              <li className="animate-reveal" style={rise(4)}>
                新收录了 <strong className="font-display text-title font-medium text-ink">{d.added}</strong> 道题
              </li>
            )}
            {d.exams > 0 && (
              <li className="animate-reveal" style={rise(5)}>
                交了 <strong className="font-display text-title font-medium text-ink">{d.exams}</strong> 份考卷
              </li>
            )}
          </ul>
        </>
      ),
    },
    {
      key: "rhythm",
      body: (
        <>
          <Eyebrow>学习节奏</Eyebrow>
          <h2 className="animate-reveal mt-4 text-display font-semibold tracking-tight" style={rise(1)}>
            {d.busiest ? (
              <>
                {d.period === "month" ? shortDay(d.busiest.day) : `${Number(d.busiest.day.slice(5, 7))} 月 ${Number(d.busiest.day.slice(8, 10))} 日`} 最用功，
                <br />
                一天学了 {d.busiest.count} 次
              </>
            ) : (
              "每一天都算数"
            )}
          </h2>
          {d.period === "month" ? <MonthCalendar d={d} /> : <YearColumns d={d} />}
        </>
      ),
    },
  ];
  if (d.topics.length) {
    const max = d.topics[0].count;
    list.push({
      key: "topics",
      body: (
        <>
          <Eyebrow>最常练的专题</Eyebrow>
          <h2 className="animate-reveal mt-4 text-display font-semibold tracking-tight" style={rise(1)}>
            {span}主攻「<span className="text-pine">{d.topics[0].name}</span>」
          </h2>
          <ol className="mt-8 space-y-4">
            {d.topics.map((t, i) => (
              <li key={t.name} className="animate-reveal" style={rise(2 + i)}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium">
                    <span className="mr-2 font-display text-ink-3">{i + 1}</span>
                    {t.name}
                  </span>
                  <span className="tabular shrink-0 text-ink-3">{t.count} 次</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-paper-2">
                  <div className="zl-recap-grow h-full rounded-full bg-gradient-to-r from-pine to-jade" style={{ width: `${(t.count / max) * 100}%`, animationDelay: `${260 + i * 90}ms` }} />
                </div>
              </li>
            ))}
          </ol>
        </>
      ),
    });
  }
  if (d.peakHour !== null || d.bestStreak > 1) {
    list.push({
      key: "habits",
      body: (
        <>
          <Eyebrow>学习习惯</Eyebrow>
          {d.peakHour !== null && (
            <>
              <p className="animate-reveal mt-4 flex items-baseline gap-2" style={rise(1)}>
                <CountUp value={d.peakHour} className="font-display text-[clamp(4.5rem,22vw,7rem)] leading-none font-medium text-pine" />
                <span className="text-title font-medium text-ink-2">点</span>
              </p>
              <p className="animate-reveal mt-3 text-body text-ink-2" style={rise(2)}>
                {partOfDay(d.peakHour)}是你最常学习的时候。
              </p>
            </>
          )}
          {d.bestStreak > 1 && (
            <p className="animate-reveal mt-12 flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)]" style={rise(3)}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-hard-soft text-hard">
                <Flame className="zl-recap-flame size-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-medium">最长连续学习 {d.bestStreak} 天</span>
                <span className="block text-sm text-ink-3">{d.bestStreak >= 7 ? "坚持本身就是最好的方法。" : "再多坚持几天，记忆会更牢。"}</span>
              </span>
            </p>
          )}
        </>
      ),
    });
  }
  const others = d.period === "month" ? periods.months.filter((m) => m !== d.key).slice(0, 6) : periods.years.filter((y) => y !== d.key);
  list.push({
    key: "summary",
    body: (
      <>
        <Eyebrow>{name}{d.ongoing ? "至今" : ""}</Eyebrow>
        <h2 className="animate-reveal mt-4 text-display font-semibold tracking-tight" style={rise(1)}>
          {d.activeDays >= d.days * 0.6 ? "一份漂亮的成绩单" : d.activeDays >= 7 ? "稳稳地向前走" : "每一次拾起，都在积累"}
        </h2>
        <dl className="mt-8 grid grid-cols-2 gap-3">
          {[
            ["学习天数", `${d.activeDays}`, "天"],
            ["学习次数", `${d.total}`, "次"],
            ["答到熟悉", `${d.familiar}`, "次"],
            ["最长连续", `${d.bestStreak}`, "天"],
          ].map(([label, value, unit], i) => (
            <div key={label} className="animate-reveal rounded-2xl border border-line bg-surface p-4 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)]" style={rise(2 + i)}>
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className="mt-1">
                <span className="font-display tabular text-numeral leading-none font-medium text-pine">{value}</span>
                <span className="ml-1 text-xs text-ink-3">{unit}</span>
              </dd>
            </div>
          ))}
        </dl>
        <div className="animate-reveal mt-8 flex flex-wrap gap-3" style={rise(6)}>
          <Button variant="primary" onClick={share}>
            <Share2 className="size-4" aria-hidden="true" />
            分享回顾卡片
          </Button>
          <Link href="/today" className={buttonClass("secondary", "md")}>
            完成
          </Link>
        </div>
        {others.length > 0 && (
          <nav className="animate-reveal mt-8" style={rise(7)} aria-label="其他回顾">
            <p className="text-xs text-ink-3">{d.period === "month" ? "其他月份" : "其他年份"}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {others.map((k) => (
                <Link key={k} href={`/recap/${k}`} className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:border-line-strong hover:text-ink">
                  {periodName({ period: d.period, key: k }, thisYear)}
                </Link>
              ))}
              {d.period === "month" && (
                <Link href={`/recap/${d.key.slice(0, 4)}`} className="rounded-full border border-pine/30 bg-pine-soft px-3 py-1.5 text-sm font-medium text-pine">
                  看 {d.key.slice(0, 4)} 全年
                </Link>
              )}
            </div>
          </nav>
        )}
      </>
    ),
  });
  return list;
}

/**
 * 学习回顾 as a story: one thing per page (the period, how much, the rhythm, the topics, the habits,
 * the summary to share). Tap the right of the screen, swipe left or press → to go on; the left,
 * a swipe right or ← go back; Esc leaves.
 */
export function RecapStory({ data, thisYear, periods }: { data: RecapCard; thisYear: string; periods: { months: string[]; years: string[] } }) {
  const router = useRouter();
  const [sharing, setSharing] = useState(false);
  const all = pages(data, thisYear, () => setSharing(true), periods);
  const [index, setIndex] = useState(0);
  const dir = useStepDirection(index);
  const last = all.length - 1;
  const go = useCallback((step: number) => setIndex((i) => Math.max(0, Math.min(last, i + step))), [last]);
  const swipe = useSwipeNav({ onPrev: index > 0 ? () => go(-1) : null, onNext: index < last ? () => go(1) : null, enabled: !sharing });

  useEffect(() => {
    if (sharing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || (e.key === " " && !(e.target as HTMLElement).closest("button, a"))) {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") router.push("/today");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, router, sharing]);

  // A tap anywhere but a control turns the page: the left third back, the rest forward.
  const onTap = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("a, button, dialog, [role=dialog]")) return;
    const box = e.currentTarget.getBoundingClientRect();
    go(e.clientX - box.left < box.width / 3 ? -1 : 1);
  };

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-paper">
      <WatercolorBloom tone="morning" className="-top-32 -right-24 size-[26rem]" />
      <WatercolorBloom tone="meadow" className="-bottom-40 -left-32 size-[24rem]" />
      <header className="relative z-10 mx-auto w-full max-w-md px-4 pt-[env(safe-area-inset-top)]">
        <div className="flex gap-1.5 pt-3" role="progressbar" aria-label="回顾进度" aria-valuemin={1} aria-valuemax={all.length} aria-valuenow={index + 1}>
          {all.map((p, i) => (
            <button key={p.key} type="button" onClick={() => setIndex(i)} className="h-6 flex-1 py-2.5" aria-label={`第 ${i + 1} 页`}>
              <span className="block h-1 overflow-hidden rounded-full bg-ink/10">
                <span className={clsx("block h-full rounded-full bg-pine transition-[width] duration-500 [transition-timing-function:var(--ease-out-soft)]", i < index ? "w-full" : i === index ? "w-full zl-recap-progress" : "w-0")} />
              </span>
            </button>
          ))}
        </div>
        <div className="flex h-12 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-sm font-medium text-ink-3">知拾 · 学习回顾</span>
          {data.period === "month" && <RecapMonthNav month={data.key} current={data.ongoing} thisYear={thisYear} />}
          <Link href="/today" aria-label="关闭回顾" className="-mr-2 flex size-11 items-center justify-center rounded-xl text-ink-3 hover:bg-paper-2 hover:text-ink">
            <X className="size-5" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <main ref={swipe} onClick={onTap} className="relative z-10 mx-auto flex w-full max-w-md flex-1 cursor-pointer flex-col justify-center px-6 pb-24 select-none">
        <section key={all[index].key} aria-live="polite" aria-roledescription="回顾页" aria-label={`第 ${index + 1} 页，共 ${all.length} 页`} className="zl-swap cursor-auto" style={{ ["--dir" as string]: dir } as CSSProperties}>
          {all[index].body}
        </section>
      </main>

      <footer className="pb-safe pointer-events-none fixed inset-x-0 bottom-0 z-10">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 pb-4">
          <button type="button" onClick={() => go(-1)} disabled={index === 0} aria-label="上一页" className="pointer-events-auto flex size-11 items-center justify-center rounded-full border border-line bg-surface/80 text-ink-2 backdrop-blur disabled:opacity-0">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <span className="tabular text-xs text-ink-3">
            {index + 1} / {all.length}
          </span>
          <button type="button" onClick={() => go(1)} disabled={index === last} aria-label="下一页" className="pointer-events-auto flex size-11 items-center justify-center rounded-full border border-line bg-surface/80 text-ink-2 backdrop-blur disabled:opacity-0">
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        </div>
      </footer>

      <ShareDialog open={sharing} onClose={() => setSharing(false)} data={data} share={() => shareRecapAction(data.key)} title="学习回顾" />
    </div>
  );
}
