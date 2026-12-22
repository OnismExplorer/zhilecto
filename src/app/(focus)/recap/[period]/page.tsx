import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { X } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { sharerName } from "@/features/share/service";
import { buildRecap, parsePeriod, recapPeriods } from "@/features/share/recap";
import { periodName } from "@/features/share/recap-text";
import { RecapStory } from "@/features/share/components/recap-story";
import { RecapMonthNav } from "@/features/share/components/recap-month-nav";

export async function generateMetadata({ params }: PageProps<"/recap/[period]">): Promise<Metadata> {
  const { period } = await params;
  return { title: /^\d{4}(-\d{2})?$/.test(period) ? `${periodName({ period: period.length === 4 ? "year" : "month", key: period })}回顾` : "学习回顾" };
}

export default async function RecapPage({ params }: PageProps<"/recap/[period]">) {
  const user = await requireUser();
  const { period } = await params;
  const { data, periods, thisYear, label, current } = await withUser(user.id, async (tx) => {
    const today = localDateKey(tx.now, (await sharerName(tx, user.id)).tz);
    const p = parsePeriod(period, today);
    if (!p) notFound();
    const [data, periods] = await Promise.all([buildRecap(tx, user.id, p), recapPeriods(tx)]);
    return { data, periods, thisYear: today.slice(0, 4), label: periodName(p, today.slice(0, 4)), current: p.end >= today };
  });
  if (data) return <RecapStory data={data} thisYear={thisYear} periods={periods} />;

  // Nothing learned in it: say so, and offer the periods that have a story.
  const others = period.length === 4 ? periods.years : periods.months;
  return (
    <main className="relative mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <div className="absolute top-3 right-3 left-4 flex items-center justify-between gap-2">
        {period.length === 7 ? <RecapMonthNav month={period} current={current} thisYear={thisYear} /> : <span />}
        <Link href="/today" aria-label="关闭回顾" className="flex size-11 items-center justify-center rounded-xl text-ink-3 hover:bg-paper-2 hover:text-ink">
          <X className="size-5" aria-hidden="true" />
        </Link>
      </div>
      <p className="animate-reveal text-meta font-medium tracking-[0.14em] text-pine">学习回顾</p>
      <h1 className="animate-reveal mt-3 text-display font-semibold tracking-tight" style={{ ["--i" as string]: 1 }}>
        {label}还没有学习记录
      </h1>
      <p className="animate-reveal mt-3 text-body text-ink-3" style={{ ["--i" as string]: 2 }}>
        练一练题目、复习知识点或参加一次考试，回顾就会记下这段时间的点滴。
      </p>
      {others.length > 0 && (
        <div className="animate-reveal mt-8 flex flex-wrap gap-2" style={{ ["--i" as string]: 3 }}>
          {others.slice(0, 8).map((k) => (
            <Link key={k} href={`/recap/${k}`} className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:border-line-strong hover:text-ink">
              {periodName({ period: k.length === 4 ? "year" : "month", key: k }, thisYear)}
            </Link>
          ))}
        </div>
      )}
      <Link href="/today" className={buttonClass("primary", "md", "animate-reveal mt-10 self-start")} style={{ ["--i" as string]: 4 }}>
        去学习
      </Link>
    </main>
  );
}
