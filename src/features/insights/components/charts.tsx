"use client";

import Link from "next/link";
import { useState } from "react";
import { TYPE_LABEL, type QuestionType } from "@/lib/question-types";
import { Tooltip } from "@/components/ui/tooltip";
import { ChartEmpty } from "@/components/ui/empty-state";

/** Accuracy per question type: horizontal bars (one hue), value always printed. */
export function AccuracyBars({ rows }: { rows: { type: QuestionType; answered: number; accuracy: number }[] }) {
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => {
        const pct = Math.round(r.accuracy * 100);
        return (
          <Tooltip key={r.type} content={`${TYPE_LABEL[r.type]}：${r.answered} 次作答，正确率 ${pct}%`}>
          <li className="grid grid-cols-[4.5rem_1fr_3.5rem] items-center gap-3 text-sm">
            <span className="truncate text-ink-2">{TYPE_LABEL[r.type]}</span>
            <span className="relative h-2.5 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
              <span className="animate-grow absolute inset-y-0 left-0 origin-left rounded-full bg-pine" style={{ width: `${pct}%`, animationDelay: `${150 + i * 70}ms` }} />
            </span>
            <span className="tabular text-right">
              <span className="font-medium">{pct}%</span>
              <span className="block text-2xs text-ink-3">{r.answered} 次</span>
            </span>
          </li>
          </Tooltip>
        );
      })}
    </ul>
  );
}

/** Exam scores in time order: columns with a hover card; each column opens its exam. */
export function ExamTrend({ points }: { points: { id: string; title: string; date: string; score: number | null; total: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const scored = points.filter((p) => p.score !== null);
  const best = scored.length ? Math.max(...scored.map((p) => p.score!)) : null;
  const avg = scored.length ? scored.reduce((s, p) => s + p.score!, 0) / scored.length : null;
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span className="text-ink-3">
          平均 <span className="tabular font-semibold text-ink">{avg === null ? "—" : `${Math.round(avg * 100)}%`}</span>
        </span>
        <span className="text-ink-3">
          最佳 <span className="tabular font-semibold text-ink">{best === null ? "—" : `${Math.round(best * 100)}%`}</span>
        </span>
        <span className="text-ink-3">
          共 <span className="tabular font-semibold text-ink">{points.length}</span> 场
        </span>
      </div>
      <div className="relative h-44" onPointerLeave={() => setHover(null)}>
        {[0, 50, 100].map((g) => (
          <div key={g} className="absolute inset-x-0 ml-6 border-t border-dashed border-line" style={{ bottom: `${g}%` }}>
            <span className="tabular absolute -top-2 -left-1 -translate-x-full text-3xs text-ink-3">{g}</span>
          </div>
        ))}
        <div className="absolute inset-0 ml-6 flex items-end gap-1.5">
          {points.map((p, i) => {
            const pct = p.score === null ? 0 : Math.round(p.score * 100);
            return (
              <Link
                key={p.id}
                href={`/exams/${p.id}`}
                onPointerEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                aria-label={`${p.title}，${p.date}，${p.score === null ? "待自评" : `正确率 ${pct}%`}`}
                className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
              >
                <span
                  className="animate-grow block w-full max-w-9 origin-bottom rounded-t-sm transition-colors"
                  style={{ height: `${Math.max(pct, 2)}%`, background: hover === i ? "var(--pine)" : "var(--rate-2)", animationName: "zl-grow-y", animationDelay: `${120 + i * 50}ms` }}
                />
                {i === points.length - 1 && p.score !== null && <span className="tabular absolute text-2xs font-medium text-ink" style={{ bottom: `calc(${Math.max(pct, 2)}% + 2px)` }}>{pct}%</span>}
              </Link>
            );
          })}
        </div>
        {hover !== null && points[hover] && (
          <div className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-float" style={{ left: `calc(1.5rem + ${((hover + 0.5) / points.length) * 100}% - ${((hover + 0.5) / points.length) * 1.5}rem)` }}>
            <div className="max-w-48 truncate font-medium text-ink">{points[hover].title}</div>
            <div className="tabular text-ink-3">
              {points[hover].date} · {points[hover].score === null ? "待自评" : `${Math.round(points[hover].score! * 100)}%`} · {points[hover].total} 道
            </div>
          </div>
        )}
      </div>
      <div className={`mt-1 ml-6 flex text-3xs text-ink-3 ${points.length > 1 ? "justify-between" : "justify-center"}`}>
        <span>{points[0]?.date}</span>
        {points.length > 1 && <span>{points.at(-1)?.date}</span>}
      </div>
    </div>
  );
}

type ForecastDay = { date: string; questions: number; cards: number };
const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
const dayLabel = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const weekday = (date: string) => `周${WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()]}`;

/**
 * Review load of the next 30 days: one stacked column per day (questions, then knowledge cards),
 * a hover / focus card that stays inside the chart, and the same numbers as a table for screen
 * readers. Today includes what is overdue.
 */
export function ForecastChart({ days, overdue, newRemaining, dailyNewLimit }: { days: ForecastDay[]; overdue: number; newRemaining: number; dailyNewLimit: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = days.map((d) => d.questions + d.cards);
  const max = Math.max(1, ...totals);
  // A round, even axis maximum, so the middle gridline is a whole number too.
  const top = [4, 10, 20, 40, 60, 100, 200, 400, 1000, 2000, 4000].find((n) => n >= max) ?? Math.ceil(max / 2) * 2;
  const week = totals.slice(0, 7).reduce((a, b) => a + b, 0);
  const peak = totals.indexOf(Math.max(...totals));
  const hasCards = days.some((d) => d.cards > 0);
  const newDays = dailyNewLimit > 0 ? Math.ceil(newRemaining / dailyNewLimit) : null;
  const h = hover !== null ? days[hover] : null;
  const pos = hover !== null ? ((hover + 0.5) / days.length) * 100 : 0;

  const planned = totals.some((n) => n > 0);

  return (
    <div className="[--forecast-cards:color-mix(in_oklab,var(--pine)_38%,var(--surface))]">
      <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
        <Stat label="今天" value={`${totals[0]} 道`} hint={overdue ? `含逾期 ${overdue}` : "没有逾期"} />
        <Stat label="未来 7 天" value={`${week} 道`} hint={week ? `日均 ${week / 7 >= 10 ? Math.round(week / 7) : (week / 7).toFixed(1)}` : "暂无安排"} />
        <Stat label="最忙的一天" value={totals[peak] ? `${totals[peak]} 道` : "—"} hint={totals[peak] ? `${dayLabel(days[peak].date)} ${weekday(days[peak].date)}` : "暂无安排"} />
        <Stat label="未学的新题" value={`${newRemaining} 道`} hint={newRemaining ? (newDays ? `每日 ${dailyNewLimit} 道约 ${newDays} 天学完` : "每日新题上限为 0") : "全部学过"} />
      </dl>
      {hasCards && (
        <div className="mb-2 flex gap-4 text-xs text-ink-2" aria-hidden="true">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-pine" />
            题目
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: "var(--forecast-cards)" }} />
            知识卡片
          </span>
        </div>
      )}
      {planned ? (
        <>
          <div className="relative h-44" onPointerLeave={() => setHover(null)}>
            {[0, 0.5, 1].map((g) => (
              <div key={g} className="absolute inset-x-0 ml-6 border-t border-dashed border-line" style={{ bottom: `${g * 100}%` }}>
                <span className="tabular absolute -top-2 -left-1 -translate-x-full text-3xs text-ink-3">{Math.round(top * g)}</span>
              </div>
            ))}
            <div className="absolute inset-0 ml-6 flex items-end gap-[2px] sm:gap-1" role="list" aria-label="未来 30 天每天的复习量">
              {days.map((d, i) => {
                const total = d.questions + d.cards;
                return (
                  <span
                    key={d.date}
                    role="listitem"
                    tabIndex={0}
                    onPointerEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    aria-label={`${dayLabel(d.date)} ${weekday(d.date)}：题目 ${d.questions} 道${hasCards ? `，知识卡片 ${d.cards} 张` : ""}`}
                    className="flex h-full min-w-0 flex-1 flex-col items-stretch justify-end rounded-t-sm outline-none focus-visible:ring-2 focus-visible:ring-pine/40"
                  >
                    <span
                      className="animate-grow flex origin-bottom flex-col justify-end gap-[2px] transition-opacity"
                      style={{ height: `${(total / top) * 100}%`, animationName: "zl-grow-y", animationDelay: `${80 + i * 18}ms`, opacity: hover === null || hover === i ? 1 : 0.45 }}
                    >
                      {d.cards > 0 && <span className="rounded-t-sm" style={{ flexGrow: d.cards, background: "var(--forecast-cards)" }} />}
                      {d.questions > 0 && <span className={d.cards ? "" : "rounded-t-sm"} style={{ flexGrow: d.questions, background: i === 0 && overdue ? "var(--hard)" : "var(--pine)" }} />}
                    </span>
                  </span>
                );
              })}
            </div>
            {h && (
              // Anchored by the same share of its own width as its position, so it never leaves the chart.
              <div className="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-xl border border-line bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-float" style={{ left: `calc(1.5rem + (100% - 1.5rem) * ${pos / 100})`, transform: `translate(-${pos}%, -100%)` }}>
                <div className="font-medium text-ink">
                  {hover === 0 ? "今天" : dayLabel(h.date)} · {weekday(h.date)}
                </div>
                <div className="tabular text-ink-2">
                  题目 {h.questions} 道{hover === 0 && overdue ? `（含逾期 ${overdue}）` : ""}
                  {hasCards && ` · 知识卡片 ${h.cards} 张`}
                </div>
              </div>
            )}
          </div>
          <div className="mt-1 ml-6 flex justify-between text-3xs text-ink-3" aria-hidden="true">
            {[0, 7, 14, 21, days.length - 1].map((i) => (
              <span key={i}>{i === 0 ? "今天" : dayLabel(days[i].date)}</span>
            ))}
          </div>
        </>
      ) : (
        <ChartEmpty>还没有安排复习。学过的题会按掌握程度排到之后的日子，在这里看到每天的量。</ChartEmpty>
      )}
      {overdue > 0 && <p className="mt-3 text-xs text-ink-3">今天的柱子以橙色显示，表示其中有逾期未复习的题目。</p>}
      <table className="sr-only">
        <caption>未来 30 天复习量</caption>
        <thead>
          <tr>
            <th>日期</th>
            <th>题目</th>
            <th>知识卡片</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{d.questions}</td>
              <td>{d.cards}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="tabular mt-0.5 text-lg font-semibold text-ink">{value}</dd>
      <dd className="truncate text-2xs text-ink-3">{hint}</dd>
    </div>
  );
}
