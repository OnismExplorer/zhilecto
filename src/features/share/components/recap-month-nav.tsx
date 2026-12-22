import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { periodName, shiftMonth } from "../recap-text";

/** Step to the month before (or after, once it has begun) a month's 学习回顾, data or not. */
export function RecapMonthNav({ month, current, thisYear }: { month: string; current: boolean; thisYear: string }) {
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const cls = "zl-press inline-flex h-9 items-center gap-0.5 rounded-full px-2.5 text-sm text-ink-2 hover:bg-paper-2 hover:text-ink";
  return (
    <nav aria-label="切换月份" className="flex items-center gap-1">
      <Link href={`/recap/${prev}`} className={cls} aria-label={`上一个月：${periodName({ period: "month", key: prev })}`}>
        <ChevronLeft className="size-4" aria-hidden="true" />
        {periodName({ period: "month", key: prev }, thisYear)}
      </Link>
      {!current && (
        <Link href={`/recap/${next}`} className={cls} aria-label={`下一个月：${periodName({ period: "month", key: next })}`}>
          {periodName({ period: "month", key: next }, thisYear)}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </nav>
  );
}
