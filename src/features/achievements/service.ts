import "server-only";
import type { Tx } from "@/lib/db";
import { getEngagement, type Engagement } from "@/features/engagement/service";
import { award } from "@/features/points/service";
import { notify } from "@/features/notifications/service";
import { ACHIEVEMENT_POINTS, ACHIEVEMENTS, type AchievementMetric } from "./catalog";

export type AchievementMetrics = Record<AchievementMetric, number>;
export type AchievementState = { code: string; unlockedAt: Date | null; value: number };

const n = async (q: PromiseLike<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);

/** The numbers behind the achievements, for the account of this transaction. */
export async function achievementMetrics(tx: Tx, e: Pick<Engagement, "best" | "activeDays">): Promise<AchievementMetrics> {
  const own = tx.owner();
  return {
    reviews: (await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE ${own}`)) + (await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_review_logs WHERE ${own}`)),
    best: e.best,
    activeDays: e.activeDays,
    questions: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE ${own} AND archived_at IS NULL`),
    knowledge: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_items WHERE ${own} AND archived_at IS NULL`),
    exams: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM exams WHERE ${own} AND status = 'submitted'`),
    // Every item scored in full (or, unscored, answered correctly).
    perfectExams: await n(tx<{ n: number }[]>`
      SELECT count(*) AS n FROM exams e WHERE ${tx.owner("e")} AND e.status = 'submitted'
        AND EXISTS (SELECT 1 FROM exam_items i WHERE i.exam_id = e.id AND ${tx.owner("i")})
        AND NOT EXISTS (SELECT 1 FROM exam_items i WHERE i.exam_id = e.id AND ${tx.owner("i")}
          AND COALESCE(i.score, CASE WHEN i.is_correct = ${true} THEN 1 ELSE 0 END) < 1)`),
    interviews: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM interview_sessions WHERE ${own} AND status = 'completed'`),
    contributions: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM bank_contributions WHERE ${own} AND status = 'approved'`),
    shares: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM share_cards WHERE ${own}`),
  };
}

/**
 * Unlocks what the account has reached (each once: points, a notification) and returns every
 * achievement with its progress. Called where the account looks at them (我的, 成就).
 */
export async function syncAchievements(tx: Tx, ownerId: string, e?: Pick<Engagement, "best" | "activeDays">): Promise<{ states: AchievementState[]; unlocked: string[] }> {
  const metrics = await achievementMetrics(tx, e ?? (await getEngagement(tx, ownerId, 1)));
  const have = new Map(
    (await tx<{ code: string; unlockedAt: Date }[]>`SELECT code, unlocked_at FROM achievements WHERE ${tx.owner()}`).map((r) => [r.code, r.unlockedAt]),
  );
  const unlocked: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (have.has(a.code) || metrics[a.metric] < a.goal) continue;
    const res = await tx`INSERT INTO achievements (owner_id, code, unlocked_at) VALUES (${ownerId}, ${a.code}, ${tx.now}) ON CONFLICT (owner_id, code) DO NOTHING`;
    if (!res.count) continue;
    have.set(a.code, tx.now);
    unlocked.push(a.code);
    await award(tx, ownerId, "achievement", a.code, ACHIEVEMENT_POINTS);
    await notify(tx, ownerId, { kind: "achievement", title: `解锁成就「${a.title}」`, body: `${a.desc}，获得 ${ACHIEVEMENT_POINTS} 积分。`, href: "/achievements" });
  }
  return {
    states: ACHIEVEMENTS.map((a) => ({ code: a.code, unlockedAt: have.get(a.code) ?? null, value: metrics[a.metric] })),
    unlocked,
  };
}
