import { clsx } from "clsx";
import { RATING_LABEL } from "@/lib/review/scheduler";
import { Disclosure } from "@/components/ui/disclosure";
import { scrollArea } from "@/components/ui/scroll-area";
import { ChartEmpty } from "@/components/ui/empty-state";

type Day = { day: string; again: number; hard: number; good: number };

const SERIES = [
  { key: "good", cls: "bg-rate-3" },
  { key: "hard", cls: "bg-rate-2" },
  { key: "again", cls: "bg-rate-1" },
] as const;

/**
 * Self-ratings per day, stacked by rating (ordinal one-hue ramp). Each column has a hover/focus
 * tooltip; the same numbers are available as a table.
 */
export function ActivityChart({ days }: { days: Day[] }) {
  const max = Math.max(1, ...days.map((d) => d.again + d.hard + d.good));
  const tick = max <= 5 ? max : Math.ceil(max / 5) * 5;
  const label = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  if (days.every((d) => d.again + d.hard + d.good === 0)) return <ChartEmpty>近 {days.length} 天还没有自评，练几道题后这里会显示每天的掌握情况。</ChartEmpty>;
  return (
    <figure>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-ink-2" aria-hidden="true">
        {[...SERIES].reverse().map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${s.cls}`} />
            {RATING_LABEL[s.key]}
          </span>
        ))}
      </div>
      <div className="relative">
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-line" aria-hidden="true">
          <span className="absolute -top-2.5 right-0 bg-surface pl-1 text-2xs text-ink-3 tabular">{tick}</span>
        </div>
        <div className="flex h-40 items-end gap-1 border-b border-line-strong pt-1 pr-7 sm:gap-2" role="img" aria-label={`近 ${days.length} 天每日自评数量`}>
          {days.map((d) => {
            const total = d.again + d.hard + d.good;
            return (
              <div key={d.day} tabIndex={0} className="group relative flex h-full flex-1 flex-col items-center justify-end rounded-md">
                <div className="flex w-full max-w-6 flex-col justify-end gap-[2px]" style={{ height: `${(total / tick) * 100}%` }}>
                  {SERIES.map((s, i) =>
                    d[s.key] > 0 ? (
                      <span key={s.key} className={`${s.cls} ${i === SERIES.findIndex((x) => d[x.key] > 0) ? "rounded-t-sm" : ""}`} style={{ flexGrow: d[s.key] }} />
                    ) : null,
                  )}
                </div>
                <div className="pointer-events-none absolute bottom-full z-10 mb-2 hidden w-max rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink-2 shadow-float group-hover:block group-focus:block">
                  <div className="font-medium text-ink">{d.day}</div>
                  <div className="tabular">共 {total} 次</div>
                  {[...SERIES].reverse().map((s) => (
                    <div key={s.key} className="tabular">
                      {RATING_LABEL[s.key]} {d[s.key]}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 flex gap-1 pr-7 text-2xs text-ink-3 sm:gap-2" aria-hidden="true">
          {days.map((d, i) => (
            <span key={d.day} className="flex-1 text-center tabular">
              {i % 2 === days.length % 2 ? label(d.day) : ""}
            </span>
          ))}
        </div>
      </div>
      <Disclosure className="mt-3 text-sm" summaryClassName="text-ink-3" summary={<>以表格查看</>}>
        <div className={clsx("mt-2", scrollArea("x"))}>
          <table className="w-full text-left text-meta tabular">
            <thead className="text-ink-3">
              <tr>
                <th className="py-1 pr-3 font-normal">日期</th>
                {[...SERIES].reverse().map((s) => (
                  <th key={s.key} className="py-1 pr-3 font-normal">
                    {RATING_LABEL[s.key]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.day} className="border-t border-line">
                  <td className="py-1 pr-3">{d.day}</td>
                  <td className="py-1 pr-3">{d.again}</td>
                  <td className="py-1 pr-3">{d.hard}</td>
                  <td className="py-1 pr-3">{d.good}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    </figure>
  );
}
