"use client";

import { clsx } from "clsx";
import { useMemo, useState, type CSSProperties } from "react";
import { CalendarGrid, calendarWeeks } from "@/components/ui/calendar-grid";
import { Segmented } from "@/components/ui/choice";
import { Disclosure } from "@/components/ui/disclosure";
import { scrollArea } from "@/components/ui/scroll-area";
import { compactCount } from "@/lib/count";
import type { UsageDay } from "../usage";

type Metric = "calls" | "tokens";
const METRIC: Record<Metric, { label: string; unit: string }> = { calls: { label: "调用次数", unit: "次" }, tokens: { label: "Token", unit: "token" } };

/** One hue from the empty cell to the full accent: more is darker (lighter in the dark theme). */
const STEPS = [22, 46, 72, 100].map((p): CSSProperties => ({ background: `color-mix(in oklab, var(--pine) ${p}%, var(--heat-0))` }));
const EMPTY: CSSProperties = { background: "var(--heat-0)", boxShadow: "inset 0 0 0 1px rgb(var(--shade) / 0.07)" };

/** Where the second to fourth steps begin: quarters of the days in use, so one busy day does not flatten the rest. */
function bounds(values: number[]) {
  const used = values.filter((v) => v > 0).sort((a, b) => a - b);
  return [0.25, 0.5, 0.75].map((q) => used[Math.min(used.length - 1, Math.floor(q * used.length))] ?? 0);
}

const date = (day: string) => `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;

/** AI calls or tokens by day over the last half year, as a calendar heat map. */
export function UsageHeatmap({ days, title }: { days: UsageDay[]; title: string }) {
  const [metric, setMetric] = useState<Metric>("calls");
  const weeks = useMemo(() => calendarWeeks(days), [days]);
  const limits = useMemo(() => bounds(days.map((d) => d[metric])), [days, metric]);
  const used = days.filter((d) => d[metric] > 0);
  const total = used.reduce((n, d) => n + d[metric], 0);
  const top = used.reduce<UsageDay | null>((a, d) => (!a || d[metric] > a[metric] ? d : a), null);
  const { unit, label } = METRIC[metric];
  const step = (v: number) => (v <= 0 ? -1 : v < limits[0] ? 0 : v < limits[1] ? 1 : v < limits[2] ? 2 : 3);
  const facts: [string, string, string?][] = [
    [`半年${label === "Token" ? " token" : "调用"}`, compactCount(total)],
    ["有调用的天数", `${used.length} 天`],
    ["这些天平均", used.length ? compactCount(Math.round(total / used.length)) : "—"],
    ["最多的一天", top ? compactCount(top[metric]) : "—", top ? date(top.day) : undefined],
  ];
  return (
    <section className="rounded-2xl border border-line bg-surface p-5" aria-label={title}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium">{title}</h2>
        <Segmented size="sm" aria-label="热力图统计内容" value={metric} onChange={setMetric} options={[{ value: "calls", label: "调用次数" }, { value: "tokens", label: "Token" }]} />
      </div>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-8">
        <div className="min-w-0 lg:flex-[3]">
          <CalendarGrid
            key={metric}
            weeks={weeks}
            cell={(d) => {
              const s = step(d[metric]);
              return s < 0 ? EMPTY : STEPS[s];
            }}
            describe={(d) => `${date(d.day)}：${d.calls ? `${d.calls.toLocaleString("zh-CN")} 次调用 · ${compactCount(d.tokens)} token` : "没有调用"}`}
          />
          <div className="mt-2 flex items-center justify-end gap-1 text-2xs text-ink-3">
            <span className="mr-0.5">少</span>
            <span className="size-[11px] rounded-sm" style={EMPTY} />
            {STEPS.map((s, i) => (
              <span key={i} className="size-[11px] rounded-sm" style={s} />
            ))}
            <span className="ml-0.5">多</span>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:min-w-64 lg:flex-1 lg:grid-cols-2">
          {facts.map(([k, v, hint]) => (
            <div key={k} className="rounded-xl bg-paper-2/60 px-3 py-2.5">
              <dt className="text-2xs text-ink-3">{k}</dt>
              <dd className="tabular mt-1 font-semibold">
                {v}
                {hint && <span className="ml-1.5 text-2xs font-normal text-ink-3">{hint}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <Disclosure className="mt-2 text-xs" summaryClassName="text-ink-3" summary={<>以表格查看</>}>
        <div className={clsx("max-h-56", scrollArea())}>
          <table className="tabular w-full text-left text-xs">
            <thead className="text-ink-3">
              <tr>
                <th className="py-1 font-normal">日期</th>
                <th className="py-1 font-normal">调用（次）</th>
                <th className="py-1 font-normal">{METRIC.tokens.label}</th>
              </tr>
            </thead>
            <tbody>
              {days
                .filter((d) => d.calls > 0)
                .reverse()
                .map((d) => (
                  <tr key={d.day} className="border-t border-line">
                    <td className="py-1">{d.day}</td>
                    <td className="py-1">{d.calls.toLocaleString("zh-CN")}</td>
                    <td className="py-1">{d.tokens.toLocaleString("zh-CN")}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
      <p className="sr-only">
        {title}：共 {total} {unit}
      </p>
    </section>
  );
}
