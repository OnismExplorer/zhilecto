import type { Metadata } from "next";
import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { formatDate } from "@/lib/time";
import { ACHIEVEMENT_POINTS, ACHIEVEMENTS } from "@/features/achievements/catalog";
import { syncAchievements } from "@/features/achievements/service";
import { AchievementMedal, tierName } from "@/features/achievements/components/achievement-badge";

export const metadata: Metadata = { title: "成就" };

export default async function AchievementsPage() {
  const user = await requireUser();
  const { states, tz } = await withUser(user.id, async (tx) => {
    const [p] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`;
    return { states: (await syncAchievements(tx, user.id)).states, tz: p?.timezone ?? "Asia/Shanghai" };
  });
  const byCode = new Map(states.map((s) => [s.code, s]));
  const done = states.filter((s) => s.unlockedAt).length;
  // Unlocked first (newest first), then the closest to being unlocked.
  const list = [...ACHIEVEMENTS].sort((x, y) => {
    const a = byCode.get(x.code)!;
    const b = byCode.get(y.code)!;
    if (a.unlockedAt && b.unlockedAt) return b.unlockedAt.getTime() - a.unlockedAt.getTime();
    if (a.unlockedAt || b.unlockedAt) return a.unlockedAt ? -1 : 1;
    return b.value / y.goal - a.value / x.goal;
  });
  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/me">我的</BackLink>
      <PageHeader title="成就" description={`已解锁 ${done} / ${ACHIEVEMENTS.length} 个。每个成就第一次解锁时获得 ${ACHIEVEMENT_POINTS} 积分。`} />
      <ul className="grid gap-3 sm:grid-cols-2">
        {list.map((a) => {
          const s = byCode.get(a.code)!;
          const unlocked = Boolean(s.unlockedAt);
          const progress = Math.min(1, s.value / a.goal);
          return (
            <li key={a.code} className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4">
              <AchievementMedal a={a} unlocked={unlocked} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{a.title}</span>
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-line px-1 text-2xs text-ink-3">{tierName(a)}</span>
                </div>
                <div className="text-sm text-ink-3">{a.desc}</div>
                {unlocked ? (
                  <div className="mt-1.5 text-xs text-pine">解锁于 {formatDate(s.unlockedAt!, tz)}</div>
                ) : (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-wash-2" role="progressbar" aria-valuemin={0} aria-valuemax={a.goal} aria-valuenow={Math.min(s.value, a.goal)} aria-label={`${a.title} 进度`}>
                      <div className="h-full rounded-full bg-pine/70" style={{ width: `${progress * 100}%` }} />
                    </div>
                    <span className="tabular text-xs text-ink-3">
                      {Math.min(s.value, a.goal)} / {a.goal}
                    </span>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
