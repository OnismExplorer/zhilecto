import { clsx } from "clsx";

/**
 * A small bar chart of one count per day (one series, so no legend: the title names it). Bars
 * grow from the baseline with rounded tops and a 2px gap; each shows its day and value on hover
 * or keyboard focus, and a hidden table carries the same numbers for screen readers.
 */
export function DayBars({
  title,
  unit,
  data,
  className,
  span = "近 14 天",
  endLabel = "今天",
}: {
  title: string;
  unit: string;
  /** `label` names a bar that stands for more than its day. */
  data: { day: string; value: number; label?: string }[];
  className?: string;
  span?: string;
  endLabel?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((s, d) => s + d.value, 0);
  const date = (day: string) => `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
  const label = (d: { day: string; label?: string }) => d.label ?? date(d.day);
  return (
    <figure className={clsx("rounded-2xl border border-line bg-surface p-5", className)}>
      <figcaption className="mb-4 flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-ink-3">
          {span}共 <span className="tabular font-medium text-ink-2">{total}</span> {unit}
        </span>
      </figcaption>
      <div className="relative flex h-28 items-end gap-[2px] border-b border-line" aria-hidden="true">
        {data.map((d) => (
          <div key={d.day} tabIndex={-1} className="group relative flex h-full flex-1 items-end justify-center outline-none">
            <div
              className={clsx("w-full max-w-6 rounded-t-[4px] transition-[height] duration-500", d.value ? "bg-pine/85 group-hover:bg-pine" : "bg-line/70")}
              style={{ height: d.value ? `${Math.max(6, (d.value / max) * 100)}%` : "2px" }}
            />
            <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-md bg-ink px-2 py-1 text-2xs whitespace-nowrap text-paper shadow-float group-first:left-0 group-last:right-0 group-hover:block">
              {label(d)} · {d.value} {unit}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs text-ink-3" aria-hidden="true">
        <span>{date(data[0]?.day ?? "")}</span>
        <span>{endLabel}</span>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th scope="row">{label(d)}</th>
              <td>
                {d.value} {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
