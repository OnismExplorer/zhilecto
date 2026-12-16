import { ChevronRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { periodName } from "../recap-text";

/** The today page's invitation to last month's (and in January last year's) 学习回顾. */
export function RecapBanner({ month, year }: { month: string; year: string | null }) {
  const name = periodName({ period: "month", key: month });
  return (
    <section aria-label="学习回顾" className="animate-reveal">
      <Link
        href={`/recap/${month}`}
        data-spotlight
        className="zl-press group relative flex items-center gap-3 overflow-hidden rounded-2xl border border-pine/20 bg-gradient-to-br from-pine-soft via-surface to-surface p-4 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)]"
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-pine text-on-pine shadow-[var(--glow-pine)]">
          <Sparkles className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{name}的学习回顾</span>
          <span className="block truncate text-xs text-ink-3">学了多少、最常练什么、什么时候最用功</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-pine transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
      {year && (
        <Link href={`/recap/${year}`} className="mt-2 flex items-center justify-center gap-1 rounded-xl py-2 text-sm font-medium text-pine hover:bg-pine-soft">
          还有 {year} 年的全年回顾
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </section>
  );
}
