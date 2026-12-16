import "server-only";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import type { Engagement } from "@/features/engagement/service";
import { FREEZE_CAP, shiftDay } from "@/features/engagement/streak";
import { localMidnight } from "@/lib/time";
import { POINTS, rewardById, WEARABLES, type WearKind } from "./catalog";

/**
 * Points: a ledger of awards and spending. An award has a reason and a reference (the day, the
 * milestone, the contribution) and is recorded at most once for them; spending has no reference.
 */

export async function pointBalance(tx: Tx, ownerId: string) {
  const [row] = await tx<{ n: number | null }[]>`SELECT sum(delta) AS n FROM point_ledger WHERE owner_id = ${ownerId}`;
  return Number(row?.n ?? 0);
}

/** Awards points once for (reason, ref); true when this call awarded them. */
export async function award(tx: Tx, ownerId: string, reason: string, ref: string, delta: number) {
  const res = await tx`
    INSERT INTO point_ledger (owner_id, delta, reason, ref, created_at) VALUES (${ownerId}, ${delta}, ${reason}, ${ref}, ${tx.now})
    ON CONFLICT (owner_id, reason, ref) WHERE ref IS NOT NULL DO NOTHING`;
  return res.count > 0;
}

/**
 * The Mondays of the weeks that were sunny in the 拾光日历 (all seven days studied) among the last
 * two: this week once its Sunday is studied, and last week (if today's page wasn't opened then).
 */
export function sunnyWeeks(days: { day: string; count: number }[]): string[] {
  const byDay = new Map(days.map((d) => [d.day, d.count]));
  const today = days.at(-1)?.day;
  if (!today) return [];
  const [y, m, d] = today.split("-").map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday 0
  const mondays = [shiftDay(today, -dow), shiftDay(today, -dow - 7)];
  return mondays.filter((mon) => Array.from({ length: 7 }, (_, i) => shiftDay(mon, i)).every((day) => day <= today && (byDay.get(day) ?? 0) > 0));
}

/**
 * The day's goal and bloom, sunny weeks and streak milestones (each awarded once; called after
 * study and when today's numbers are read). `e.days` should cover at least the last 14 days.
 */
export async function settleDailyPoints(tx: Tx, ownerId: string, e: Engagement) {
  const today = e.days.at(-1)?.day;
  if (today && e.today >= e.goal) await award(tx, ownerId, "goal", today, POINTS.goal);
  if (today && e.today >= e.goal * 2) await award(tx, ownerId, "bloom", today, POINTS.bloom);
  for (const monday of sunnyWeeks(e.days)) await award(tx, ownerId, "sunny_week", monday, POINTS.sunnyWeek);
  for (const [days, points] of Object.entries(POINTS.streak)) {
    if (e.streak >= Number(days)) await award(tx, ownerId, "streak", `streak-${days}`, points);
  }
}

/** Points earned since `since` (newest last), for the reward toast; at most `limit`. */
export async function awardsSince(tx: Tx, ownerId: string, since: Date, limit = 6) {
  const rows = await tx<{ id: string; delta: number; reason: string; ref: string | null; createdAt: Date }[]>`
    SELECT id, delta, reason, ref, created_at FROM point_ledger
    WHERE owner_id = ${ownerId} AND delta > 0 AND created_at > ${since}
    ORDER BY created_at DESC LIMIT ${limit}`;
  // Earned together (one settlement): the day's own first, achievements last.
  const rank = (reason: string) => ["goal", "bloom", "sunny_week", "streak"].indexOf(reason) + 1 || (reason === "achievement" ? 9 : 5);
  return rows
    .map((r) => ({ ...r, delta: Number(r.delta) }))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || rank(a.reason) - rank(b.reason));
}

export type PointsView = {
  balance: number;
  unlocked: string[];
  /** What is worn, per kind ("" none). */
  worn: Record<WearKind, string>;
  restCards: number;
};

export async function pointsView(tx: Tx, ownerId: string): Promise<PointsView> {
  const [p] = await tx<{ cardTheme: string; avatarFrame: string; glassSkin: string; plantKind: string; restCards: number }[]>`
    SELECT card_theme, avatar_frame, glass_skin, plant_kind, rest_cards FROM profiles WHERE owner_id = ${ownerId}`;
  return {
    balance: await pointBalance(tx, ownerId),
    unlocked: (await tx<{ item: string }[]>`SELECT item FROM reward_unlocks WHERE owner_id = ${ownerId}`).map((r) => r.item),
    worn: { card_theme: p?.cardTheme ?? "", avatar_frame: p?.avatarFrame ?? "", glass_skin: p?.glassSkin ?? "", plant_kind: p?.plantKind ?? "" },
    restCards: p?.restCards ?? 0,
  };
}

export type PointEntry = { delta: number; reason: string; ref: string | null; createdAt: Date };

/** 积分明细's filters: income, spending or both, within local days `from`–`to` (inclusive, either open). */
export type LedgerQuery = { kind: "all" | "in" | "out"; from: string | null; to: string | null; page: number; pageSize: number };

export type LedgerPage = {
  rows: PointEntry[];
  /** Lines matching the whole query (for the pages). */
  total: number;
  /** Over the date range, whatever the kind: points earned and spent (positive), and how many lines each. */
  income: number;
  expense: number;
  incomeCount: number;
  expenseCount: number;
};

/** A page of the ledger, newest first, with the range's totals (read only when 积分明细 is opened). */
export async function pointLedger(tx: Tx, ownerId: string, tz: string, q: LedgerQuery): Promise<LedgerPage> {
  const from = q.from ? tx`AND created_at >= ${localMidnight(q.from, tz)}` : tx``;
  const to = q.to ? tx`AND created_at < ${localMidnight(shiftDay(q.to, 1), tz)}` : tx``;
  const kind = q.kind === "in" ? tx`AND delta > 0` : q.kind === "out" ? tx`AND delta < 0` : tx``;
  const [t] = await tx<{ income: number | string | null; expense: number | string | null; incomeCount: number | string | null; expenseCount: number | string | null }[]>`
    SELECT COALESCE(sum(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) AS income,
           COALESCE(sum(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS expense,
           COALESCE(sum(CASE WHEN delta > 0 THEN 1 ELSE 0 END), 0) AS income_count,
           COALESCE(sum(CASE WHEN delta < 0 THEN 1 ELSE 0 END), 0) AS expense_count
    FROM point_ledger WHERE owner_id = ${ownerId} ${from} ${to}`;
  const totals = { income: Number(t?.income ?? 0), expense: Number(t?.expense ?? 0), incomeCount: Number(t?.incomeCount ?? 0), expenseCount: Number(t?.expenseCount ?? 0) };
  const total = q.kind === "in" ? totals.incomeCount : q.kind === "out" ? totals.expenseCount : totals.incomeCount + totals.expenseCount;
  const rows = await tx<PointEntry[]>`
    SELECT delta, reason, ref, created_at FROM point_ledger WHERE owner_id = ${ownerId} ${kind} ${from} ${to}
    ORDER BY created_at DESC, id DESC LIMIT ${q.pageSize} OFFSET ${(Math.max(1, q.page) - 1) * q.pageSize}`;
  return { rows, total, ...totals };
}

/** Spends points on a reward. Serialized per account (the profile row is locked first). */
export async function redeem(tx: Tx, ownerId: string, itemId: string) {
  const item = rewardById(itemId);
  if (!item) throw new ActionFailure("NOT_FOUND", "没有这件商品。");
  const [p] = await tx<{ restCards: number }[]>`SELECT rest_cards FROM profiles WHERE owner_id = ${ownerId}${tx.forUpdate()}`;
  const balance = await pointBalance(tx, ownerId);
  if (balance < item.price) throw new ActionFailure("CONFLICT", `积分不够：还差 ${item.price - balance} 分。`);
  if (item.kind === "rest_card") {
    if ((p?.restCards ?? 0) >= FREEZE_CAP) throw new ActionFailure("CONFLICT", `休息卡最多存 ${FREEZE_CAP} 张。`);
    await tx`UPDATE profiles SET rest_cards = rest_cards + 1 WHERE owner_id = ${ownerId}`;
  } else {
    const [owned] = await tx`SELECT 1 FROM reward_unlocks WHERE owner_id = ${ownerId} AND item = ${item.id}`;
    if (owned) throw new ActionFailure("CONFLICT", "已经拥有了。");
    await tx`INSERT INTO reward_unlocks (owner_id, item, unlocked_at) VALUES (${ownerId}, ${item.id}, ${tx.now})`;
    // Something new is worn at once.
    await tx`UPDATE profiles SET ${tx.ident(WEARABLES[item.kind].column)} = ${item.value!} WHERE owner_id = ${ownerId}`;
  }
  await tx`INSERT INTO point_ledger (owner_id, delta, reason, ref, created_at) VALUES (${ownerId}, ${-item.price}, ${`redeem:${item.id}`}, NULL, ${tx.now})`;
  return { balance: balance - item.price };
}

/** Wears an owned card theme, avatar frame, glass or plant (or none: ""). */
export async function wear(tx: Tx, ownerId: string, kind: WearKind, value: string) {
  const w = WEARABLES[kind];
  if (!w || !w.values.includes(value)) throw new ActionFailure("VALIDATION", "无效的选择。");
  if (value) {
    const [owned] = await tx`SELECT 1 FROM reward_unlocks WHERE owner_id = ${ownerId} AND item = ${`${w.prefix}:${value}`}`;
    if (!owned) throw new ActionFailure("FORBIDDEN", "先在积分商城兑换。");
  }
  await tx`UPDATE profiles SET ${tx.ident(w.column)} = ${value} WHERE owner_id = ${ownerId}`;
}
