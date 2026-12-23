import "server-only";
import { withAdmin, withSiteCounts } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { localDateKey, localMidnight } from "@/lib/time";
import { shiftDay } from "@/features/engagement/streak";
import { audit } from "@/features/admin/audit";
import { requireAdminActor } from "@/features/admin/actor";
import { AI_FEATURES, HEAT_DAYS, siteLimitsInput, userLimitsInput, type AiFeature, type AiLimits, type UsageDay } from "./usage";

/** Who calls which model how often, for administrators with ai.manage (numbers only, no content). */
export const USAGE_RANGES = [7, 30, 90] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];
const SITE_TZ = "Asia/Shanghai";

export type UsageTotals = { calls: number; shared: number; failed: number; input: number; output: number };
export type UsageReport = {
  range: UsageRange;
  total: UsageTotals & { users: number };
  days: { day: string; calls: number; shared: number; own: number }[];
  users: (UsageTotals & { id: string; email: string; displayName: string | null; limits: { hourly: number | null; daily: number | null } })[];
  models: (UsageTotals & { model: string })[];
  features: (UsageTotals & { label: string })[];
  limits: AiLimits;
  /** The last half year by day, whatever the range (heat map). */
  heat: UsageDay[];
};

type Sums = { calls: number; shared: number | null; failed: number | null; input: number | null; output: number | null };
const totals = (r?: Sums): UsageTotals => ({ calls: Number(r?.calls ?? 0), shared: Number(r?.shared ?? 0), failed: Number(r?.failed ?? 0), input: Number(r?.input ?? 0), output: Number(r?.output ?? 0) });

export async function usageReport(adminId: string, range: UsageRange): Promise<UsageReport> {
  return withSiteCounts(async (tx) => {
    await requireAdminActor(tx, adminId, "ai.manage");
    const first = shiftDay(localDateKey(tx.now, SITE_TZ), -(range - 1));
    const where = tx`u.created_at >= ${localMidnight(first, SITE_TZ)}`;
    const sums = tx.raw(`count(*) AS calls, sum(CASE WHEN u.shared THEN 1 ELSE 0 END) AS shared, sum(CASE WHEN u.succeeded IS NOT NULL AND NOT u.succeeded THEN 1 ELSE 0 END) AS failed,
      sum(u.input_tokens) AS input, sum(u.output_tokens) AS output`);
    const day = tx.byDialect({
      postgres: "to_char(u.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD')",
      sqlite: "strftime('%Y-%m-%d', u.created_at, '+8 hours')",
      mysql: "DATE_FORMAT(DATE_ADD(u.created_at, INTERVAL 8 HOUR), '%Y-%m-%d')",
    });
    const heatFirst = shiftDay(localDateKey(tx.now, SITE_TZ), -(HEAT_DAYS - 1));
    const heat = new Map((await tx<(Sums & { day: string })[]>`SELECT ${day} AS day, ${sums} FROM ai_usage u WHERE u.created_at >= ${localMidnight(heatFirst, SITE_TZ)} GROUP BY ${day}`).map((r) => [r.day, totals(r)]));
    const [total] = await tx<(Sums & { users: number })[]>`SELECT ${sums}, count(DISTINCT u.owner_id) AS users FROM ai_usage u WHERE ${where}`;
    const byDay = new Map((await tx<(Sums & { day: string })[]>`SELECT ${day} AS day, ${sums} FROM ai_usage u WHERE ${where} GROUP BY ${day}`).map((r) => [r.day, totals(r)]));
    const byUser = await tx<(Sums & { ownerId: string })[]>`SELECT u.owner_id, ${sums} FROM ai_usage u WHERE ${where} GROUP BY u.owner_id ORDER BY count(*) DESC, u.owner_id LIMIT 50`;
    const byModel = await tx<(Sums & { model: string })[]>`SELECT COALESCE(u.model, '') AS model, ${sums} FROM ai_usage u WHERE ${where} GROUP BY COALESCE(u.model, '') ORDER BY count(*) DESC LIMIT 20`;
    const byFeature = await tx<(Sums & { feature: string })[]>`SELECT u.feature, ${sums} FROM ai_usage u WHERE ${where} GROUP BY u.feature ORDER BY count(*) DESC`;
    // Accounts with limits of their own are listed even when they made no call.
    const limits = await tx<{ userId: string; hourlyLimit: number | null; dailyLimit: number | null }[]>`SELECT user_id, hourly_limit, daily_limit FROM ai_user_limits`;
    const own = new Map(limits.map((l) => [l.userId, { hourly: l.hourlyLimit == null ? null : Number(l.hourlyLimit), daily: l.dailyLimit == null ? null : Number(l.dailyLimit) }]));
    const ids = [...new Set([...byUser.map((r) => r.ownerId), ...own.keys()])];
    const people = ids.length ? await tx<{ id: string; email: string; displayName: string | null }[]>`SELECT id, email, display_name FROM users WHERE id IN ${tx.in(ids)}` : [];
    const person = new Map(people.map((p) => [p.id, p]));
    const sumsOf = new Map(byUser.map((r) => [r.ownerId, r]));
    const [site] = await tx<{ aiHourlyLimit: number; aiDailyLimit: number | null }[]>`SELECT ai_hourly_limit, ai_daily_limit FROM system_settings WHERE id = 1`;
    return {
      range,
      heat: Array.from({ length: HEAT_DAYS }, (_, i) => {
        const key = shiftDay(heatFirst, i);
        const d = heat.get(key);
        return { day: key, calls: d?.calls ?? 0, tokens: (d?.input ?? 0) + (d?.output ?? 0) };
      }),
      total: { ...totals(total), users: Number(total?.users ?? 0) },
      days: Array.from({ length: range }, (_, i) => {
        const key = shiftDay(first, i);
        const d = byDay.get(key);
        return { day: key, calls: d?.calls ?? 0, shared: d?.shared ?? 0, own: (d?.calls ?? 0) - (d?.shared ?? 0) };
      }),
      users: ids.flatMap((id) => {
        const p = person.get(id);
        return p ? [{ id, email: p.email, displayName: p.displayName, ...totals(sumsOf.get(id)), limits: own.get(id) ?? { hourly: null, daily: null } }] : [];
      }),
      models: byModel.map((r) => ({ model: r.model || "未记录", ...totals(r) })),
      features: byFeature.map((r) => ({ label: AI_FEATURES[r.feature as AiFeature] ?? "其他", ...totals(r) })),
      limits: { hourly: Number(site.aiHourlyLimit), daily: site.aiDailyLimit == null ? null : Number(site.aiDailyLimit) },
    };
  });
}

export async function saveSiteLimits(adminId: string, input: unknown) {
  const data = siteLimitsInput.parse(input);
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "ai.manage");
    const [s] = await tx<{ aiHourlyLimit: number; aiDailyLimit: number | null }[]>`SELECT ai_hourly_limit, ai_daily_limit FROM system_settings WHERE id = 1`;
    const before = { hourly: Number(s.aiHourlyLimit), daily: s.aiDailyLimit == null ? null : Number(s.aiDailyLimit) };
    if (before.hourly === data.hourly && before.daily === data.daily) return;
    await tx`UPDATE system_settings SET ai_hourly_limit = ${data.hourly}, ai_daily_limit = ${data.daily} WHERE id = 1`;
    await audit(tx, actor, "ai.limits", { label: "全站 AI 限额" }, { limits: data, before });
  });
}

/** The site's limits and what an account has of its own. */
export async function limitsFor(adminId: string, userId: string) {
  return withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "ai.manage");
    const [s] = await tx<{ aiHourlyLimit: number; aiDailyLimit: number | null }[]>`SELECT ai_hourly_limit, ai_daily_limit FROM system_settings WHERE id = 1`;
    const [o] = await tx<{ hourlyLimit: number | null; dailyLimit: number | null }[]>`SELECT hourly_limit, daily_limit FROM ai_user_limits WHERE user_id = ${userId}`;
    const num = (v: number | null | undefined) => (v == null ? null : Number(v));
    return { site: { hourly: Number(s.aiHourlyLimit), daily: num(s.aiDailyLimit) }, own: { hourly: num(o?.hourlyLimit), daily: num(o?.dailyLimit) } };
  });
}

/** One account's own limits; null for both goes back to the site's. */
export async function saveUserLimits(adminId: string, userId: string, input: unknown) {
  const data = userLimitsInput.parse(input);
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "ai.manage");
    const [u] = await tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${userId}`;
    if (!u) throw new ActionFailure("NOT_FOUND", "用户不存在。");
    await tx`DELETE FROM ai_user_limits WHERE user_id = ${userId}`;
    if (data.hourly != null || data.daily != null) {
      await tx`INSERT INTO ai_user_limits (user_id, hourly_limit, daily_limit, updated_at) VALUES (${userId}, ${data.hourly}, ${data.daily}, ${tx.now})`;
    }
    await audit(tx, actor, "ai.user_limits", { id: userId, label: u.email }, { limits: data });
  });
}
