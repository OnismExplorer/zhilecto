// No `server-only` marker: the coding evaluation worker runs outside the React server too.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { withUser, type Tx } from "@/lib/db/core";
import { lockAccount } from "@/lib/db/account-lock";
import { ActionFailure } from "@/lib/action-failure";
import { localDateKey, localMidnight } from "@/lib/time";
import { shiftDay } from "@/features/engagement/streak";

/**
 * Every call of a model, one row each (ai_usage): reserved before the call, so failed and
 * abandoned ones count too, and completed after it with the model, the tokens and the outcome.
 * Rows hold no content. They are kept for half a year for 后台 → AI 模型 → 用量.
 */
export const AI_FEATURES = {
  split: "拆题",
  scan: "拍照录题",
  classify: "分类",
  followup: "生成追问",
  similar: "举一反三",
  jd_plan: "岗位分析",
  grade: "答案评测",
  wrong_review: "错因分析",
  interview: "模拟面试追问",
  resume: "简历深挖",
  coding_cases: "生成测试用例",
  coding_hint: "编程提示",
  code_review: "代码点评",
  prompt_coding: "AI 编程评测",
  ask: "问资料",
} as const;
export type AiFeature = keyof typeof AI_FEATURES;
const DRAFTING: readonly AiFeature[] = ["split", "scan", "classify", "followup", "similar", "jd_plan"];

export const AI_USAGE_KEEP_DAYS = 180;
export const DEFAULT_HOURLY_LIMIT = 30;

/** Calls in any hour (all models), and in any 24 hours of the site's shared model (null: no limit). */
export type AiLimits = { hourly: number; daily: number | null };
/** Who is calling, resolved before the call: their limits, and whether the shared model answers. */
export type AiCaller = { limits: AiLimits; shared: boolean };

/** An account's limits: its own where set, else the site's. Read with the schema-owner connection. */
export async function limitsOf(tx: Tx, userId: string): Promise<AiLimits> {
  const [site] = await tx<{ aiHourlyLimit: number; aiDailyLimit: number | null }[]>`SELECT ai_hourly_limit, ai_daily_limit FROM system_settings WHERE id = 1`;
  const [own] = await tx<{ hourlyLimit: number | null; dailyLimit: number | null }[]>`SELECT hourly_limit, daily_limit FROM ai_user_limits WHERE user_id = ${userId}`;
  const daily = own?.dailyLimit ?? site?.aiDailyLimit ?? null;
  return { hourly: Number(own?.hourlyLimit ?? site?.aiHourlyLimit ?? DEFAULT_HOURLY_LIMIT), daily: daily == null ? null : Number(daily) };
}

export type AiUsed = { hour: number; day: number };

/** The account's calls in the last hour, and of the shared model in the last 24 hours. */
export async function aiUsed(tx: Tx): Promise<AiUsed> {
  const ago = (h: number) => new Date(tx.now.getTime() - h * 3600_000);
  const [{ n: hour }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE ${tx.owner()} AND created_at > ${ago(1)}`;
  const [{ n: day }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE ${tx.owner()} AND shared = ${true} AND created_at > ${ago(24)}`;
  return { hour: Number(hour), day: Number(day) };
}

/** Days in the usage heat map: what is kept, less the first (partly removed) day. */
export const HEAT_DAYS = AI_USAGE_KEEP_DAYS - 1;
export type UsageDay = { day: string; calls: number; tokens: number };

/** The account's own calls and tokens by day in its time zone, with the shared model or its own key. */
export async function usageByDay(tx: Tx, tz: string): Promise<UsageDay[]> {
  const first = shiftDay(localDateKey(tx.now, tz), -(HEAT_DAYS - 1));
  const rows = await tx<{ createdAt: Date; inputTokens: number | null; outputTokens: number | null }[]>`
    SELECT created_at, input_tokens, output_tokens FROM ai_usage WHERE ${tx.owner()} AND created_at >= ${localMidnight(first, tz)}`;
  const days = new Map(Array.from({ length: HEAT_DAYS }, (_, i) => shiftDay(first, i)).map((day) => [day, { day, calls: 0, tokens: 0 }]));
  for (const r of rows) {
    const d = days.get(localDateKey(new Date(r.createdAt), tz));
    if (!d) continue;
    d.calls += 1;
    d.tokens += Number(r.inputTokens ?? 0) + Number(r.outputTokens ?? 0);
  }
  return [...days.values()];
}

/** Why `count` more calls are over the limit, or null when they fit. */
export function overLimit(used: AiUsed, { limits, shared }: AiCaller, count = 1): string | null {
  if (used.hour + count > limits.hourly) return `每小时最多使用 ${limits.hourly} 次 AI，请稍后再试。`;
  if (shared && limits.daily != null && used.day + count > limits.daily) return `共享模型每天最多使用 ${limits.daily} 次，请明天再试，或改用自己的模型密钥。`;
  return null;
}

/** Reserves one call before the model is asked; returns the row that finishAiUsage completes. */
export async function reserveAiUsage(tx: Tx, feature: AiFeature, caller: AiCaller, { count = 1, refId = null }: { count?: number; refId?: string | null } = {}): Promise<string[]> {
  await lockAccount(tx);
  const over = overLimit(await aiUsed(tx), caller, count);
  if (over) throw new ActionFailure("LIMIT", over);
  await tx`DELETE FROM ai_usage WHERE ${tx.owner()} AND created_at <= ${new Date(tx.now.getTime() - AI_USAGE_KEEP_DAYS * 86400_000)}`;
  const ids = Array.from({ length: count }, () => randomUUID());
  const kind = DRAFTING.includes(feature) ? "draft" : "grade";
  for (const id of ids) {
    await tx`INSERT INTO ai_usage (id, owner_id, kind, feature, shared, ref_id, created_at)
      VALUES (${id}, ${tx.userId}, ${kind}, ${feature}, ${caller.shared}, ${refId}, ${tx.now})`;
  }
  return ids;
}

export type AiOutcome = { ok: boolean; model?: string | null; inputTokens?: number; outputTokens?: number };

/** Notes what came of a reserved call. Never throws: the answer matters more than its record. */
export async function finishAiUsage(userId: string, where: { id: string } | { refId: string }, r: AiOutcome) {
  const tokens = (n?: number) => (Number.isFinite(n) ? Math.min(2_000_000_000, Math.max(0, Math.round(n!))) : null);
  try {
    await withUser(userId, async (tx) => {
      let id = "id" in where ? where.id : null;
      if ("refId" in where) {
        const [row] = await tx<{ id: string }[]>`SELECT id FROM ai_usage WHERE ${tx.owner()} AND ref_id = ${where.refId} AND succeeded IS NULL ORDER BY id LIMIT 1`;
        id = row?.id ?? null;
      }
      if (!id) return;
      await tx`UPDATE ai_usage SET succeeded = ${r.ok}, model = ${r.model?.slice(0, 200) ?? null}, input_tokens = ${tokens(r.inputTokens)}, output_tokens = ${tokens(r.outputTokens)}
        WHERE ${tx.owner()} AND id = ${id}`;
    });
  } catch (err) {
    console.error("could not complete an AI usage record", err);
  }
}

const hourly = z.number().int().min(1, "至少 1 次").max(1000, "最多 1000 次");
const daily = z.number().int().min(1, "至少 1 次").max(100_000, "最多 100000 次");
export const siteLimitsInput = z.object({ hourly, daily: daily.nullable() });
export const userLimitsInput = z.object({ hourly: hourly.nullable(), daily: daily.nullable() });
