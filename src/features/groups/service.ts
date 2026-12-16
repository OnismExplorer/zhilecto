import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { publicName } from "@/lib/public-name";
import { localDateKey, zonedTime } from "@/lib/time";
import { currentStreak, shiftDay, weekStart } from "@/features/engagement/streak";
import { notify } from "@/features/notifications/service";
import { pushToDevices } from "@/features/engagement/reminders";
import { dayTally, MAX_GROUPS, MAX_MEMBERS, resting, togetherStreak, weekCount, weeklyGoal } from "./together";

/**
 * 学习小组: a few people (2–6) who keep each other studying, joined by an invite link or its QR
 * code. Rules in ./together.ts. Members see each other's totals only — studied today, how much,
 * the streak and this week — never which questions or how they went. No ranking inside a group,
 * no money, no penalty for a teammate's missed day.
 *
 * The group tables have no row policies: every function here checks membership itself. Each
 * member's activity is read in that member's own context (their owner policy still applies).
 */

export const groupInput = z.object({
  name: z.string().trim().min(1, "请填写小组名称").max(30, "名称最多 30 字"),
  weeklyTarget: z.coerce.number().int().min(5, "每人每周至少 5 次").max(500, "每人每周最多 500 次").default(30),
});

export type GroupSummary = { id: string; name: string; memberCount: number; isOwner: boolean };

export type GroupMember = {
  userId: string;
  name: string;
  isOwner: boolean;
  isMe: boolean;
  /** In the member's own time zone. */
  studiedToday: boolean;
  today: number;
  streak: number;
  week: number;
  resting: boolean;
  /** I may 拍一拍 them now (they have not studied today, not muted, not yet today by me). */
  canNudge: boolean;
  nudgedToday: boolean;
};

export type GroupBoard = {
  id: string;
  name: string;
  isOwner: boolean;
  inviteToken: string | null;
  weeklyTarget: number;
  nudgesMuted: boolean;
  together: { streak: number; studiedToday: number; neededToday: number; present: number };
  goal: { target: number; done: number; active: number; weekStart: string };
  members: GroupMember[];
};

const newToken = () => randomBytes(18).toString("base64url");


type GroupRow = { id: string; ownerId: string; name: string; inviteToken: string | null; weeklyTarget: number; timezone: string };

async function groupRow(tx: Tx, groupId: string) {
  const [g] = await tx<GroupRow[]>`
    SELECT id, owner_id, name, invite_token, weekly_target, timezone FROM study_groups WHERE id = ${groupId}`;
  return g ?? null;
}

async function isMember(tx: Tx, groupId: string, userId: string) {
  const [m] = await tx`SELECT 1 FROM study_group_members WHERE group_id = ${groupId} AND user_id = ${userId}`;
  return !!m;
}

/** The group, if `userId` is in it (and its owner, when `owner` is asked for). */
async function requireGroup(tx: Tx, groupId: string, userId: string, { owner = false } = {}) {
  const g = await groupRow(tx, groupId);
  if (!g || !(await isMember(tx, groupId, userId))) throw new ActionFailure("NOT_FOUND", "小组不存在，或你已不在这个小组里。");
  if (owner && g.ownerId !== userId) throw new ActionFailure("FORBIDDEN", "只有组长可以这样做。");
  return g;
}

async function membershipCount(tx: Tx, userId: string) {
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM study_group_members WHERE user_id = ${userId}`;
  return Number(n);
}

export async function createGroup(userId: string, input: z.output<typeof groupInput>) {
  return withUser(userId, async (tx) => {
    if ((await membershipCount(tx, userId)) >= MAX_GROUPS) throw new ActionFailure("LIMIT", `最多同时加入 ${MAX_GROUPS} 个学习小组。`);
    const [p] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`;
    const id = randomUUID();
    await tx`
      INSERT INTO study_groups (id, owner_id, name, invite_token, weekly_target, timezone, created_at, updated_at)
      VALUES (${id}, ${userId}, ${input.name}, ${newToken()}, ${input.weeklyTarget}, ${p?.timezone ?? "Asia/Shanghai"}, ${tx.now}, ${tx.now})`;
    await tx`INSERT INTO study_group_members (group_id, user_id, joined_at) VALUES (${id}, ${userId}, ${tx.now})`;
    return { id };
  });
}

export async function listGroups(userId: string): Promise<GroupSummary[]> {
  return withUser(
    userId,
    async (tx) => {
      const rows = await tx<{ id: string; name: string; ownerId: string; memberCount: number }[]>`
        SELECT g.id, g.name, g.owner_id, (SELECT count(*) FROM study_group_members x WHERE x.group_id = g.id) AS member_count
        FROM study_group_members m JOIN study_groups g ON g.id = m.group_id
        WHERE m.user_id = ${userId} ORDER BY m.joined_at, g.id`;
      return rows.map((r) => ({ id: r.id, name: r.name, memberCount: Number(r.memberCount), isOwner: r.ownerId === userId }));
    },
    { readOnly: true },
  );
}

/**
 * A member's study, read in their own context (their activity stays behind its owner policy). The
 * whole history: their own streak may be far older than the group (one row per day studied).
 */
async function memberDays(userId: string) {
  return withUser(
    userId,
    async (tx) => {
      const [p] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`;
      const days = await tx<{ day: string; count: number }[]>`SELECT day, count FROM activity_days WHERE ${tx.owner()} AND count > 0`;
      const rest = await tx<{ day: string }[]>`SELECT day FROM rest_days WHERE ${tx.owner()}`;
      return {
        timezone: p?.timezone ?? "Asia/Shanghai",
        counts: new Map(days.map((d) => [d.day, Number(d.count)])),
        rest: new Set(rest.map((r) => r.day)),
      };
    },
    { readOnly: true },
  );
}

/** Everything the group's page shows, for one of its members. Null when not a member. */
export async function groupBoard(userId: string, groupId: string): Promise<GroupBoard | null> {
  const base = await withUser(
    userId,
    async (tx) => {
      const g = await groupRow(tx, groupId);
      if (!g || !(await isMember(tx, groupId, userId))) return null;
      const members = await tx<{ userId: string; joinedAt: Date; nudgesMuted: boolean; displayName: string | null; email: string }[]>`
        SELECT m.user_id, m.joined_at, m.nudges_muted, u.display_name, u.email
        FROM study_group_members m JOIN users u ON u.id = m.user_id
        WHERE m.group_id = ${groupId} ORDER BY m.joined_at, m.user_id`;
      const today = localDateKey(tx.now, g.timezone);
      // A day either side: the receiver's day (their time zone) is what a nudge is keyed by.
      const nudged = await tx<{ toUser: string; day: string }[]>`
        SELECT to_user, day FROM study_group_nudges WHERE group_id = ${groupId} AND from_user = ${userId} AND day >= ${shiftDay(today, -1)}`;
      return { g, members, nudged, now: tx.now };
    },
    { readOnly: true },
  );
  if (!base) return null;
  const { g, members, now } = base;
  const today = localDateKey(now, g.timezone);
  const days = await Promise.all(members.map((m) => memberDays(m.userId)));

  const together = members.map((m, i) => ({
    joinedDay: localDateKey(new Date(m.joinedAt), g.timezone),
    studied: (day: string) => (days[i].counts.get(day) ?? 0) > 0 || days[i].rest.has(day),
  }));
  const tally = dayTally(together, today);
  const weeks = members.map((m, i) => ({ joinedDay: together[i].joinedDay, counts: days[i].counts }));
  const me = members.find((m) => m.userId === userId)!;

  return {
    id: g.id,
    name: g.name,
    isOwner: g.ownerId === userId,
    inviteToken: g.inviteToken,
    weeklyTarget: Number(g.weeklyTarget),
    nudgesMuted: Boolean(me.nudgesMuted),
    together: { streak: togetherStreak(together, today), studiedToday: tally.studied, neededToday: tally.needed, present: tally.present },
    goal: weeklyGoal(weeks, today, Number(g.weeklyTarget)),
    members: members.map((m, i) => {
      const d = days[i];
      const ownToday = localDateKey(now, d.timezone);
      const todayCount = d.counts.get(ownToday) ?? 0;
      const isMe = m.userId === userId;
      const nudgedToday = base.nudged.some((n) => n.toUser === m.userId && n.day === ownToday);
      return {
        userId: m.userId,
        name: publicName(m, `成员 ${i + 1}`),
        isOwner: m.userId === g.ownerId,
        isMe,
        studiedToday: todayCount > 0,
        today: todayCount,
        streak: currentStreak((day) => (d.counts.get(day) ?? 0) > 0, d.rest, ownToday),
        week: weekCount(d.counts, ownToday),
        resting: resting(weeks[i], today),
        canNudge: !isMe && todayCount === 0 && !m.nudgesMuted && !nudgedToday,
        nudgedToday,
      };
    }),
  };
}

export type GroupDigest = { id: string; name: string; done: number; target: number; met: boolean; streak: number };

/**
 * 小组周报: last week's team goal (members who were in the group by last Sunday) and the
 * together streak as it stands. Null when not a member, or nobody was in the group last week
 * but the reader.
 */
export async function groupDigest(userId: string, groupId: string): Promise<GroupDigest | null> {
  const base = await withUser(
    userId,
    async (tx) => {
      const g = await groupRow(tx, groupId);
      if (!g || !(await isMember(tx, groupId, userId))) return null;
      const members = await tx<{ userId: string; joinedAt: Date }[]>`SELECT user_id, joined_at FROM study_group_members WHERE group_id = ${groupId}`;
      return { g, members, now: tx.now };
    },
    { readOnly: true },
  );
  if (!base) return null;
  const { g, now } = base;
  const today = localDateKey(now, g.timezone);
  const lastSunday = shiftDay(weekStart(today), -1);
  const members = base.members.map((m) => ({ ...m, joinedDay: localDateKey(new Date(m.joinedAt), g.timezone) }));
  const lastWeek = members.filter((m) => m.joinedDay <= lastSunday);
  if (lastWeek.length < 2) return null;
  const days = await Promise.all(members.map((m) => memberDays(m.userId)));
  const goal = weeklyGoal(
    lastWeek.map((m) => ({ joinedDay: m.joinedDay, counts: days[members.indexOf(m)].counts })),
    lastSunday,
    Number(g.weeklyTarget),
  );
  const streak = togetherStreak(
    members.map((m, i) => ({ joinedDay: m.joinedDay, studied: (day: string) => (days[i].counts.get(day) ?? 0) > 0 || days[i].rest.has(day) })),
    today,
  );
  return { id: g.id, name: g.name, done: goal.done, target: goal.target, met: goal.done >= goal.target, streak };
}

// ---------------------------------------------------------------------------
// Joining and leaving
// ---------------------------------------------------------------------------

export type GroupInvite = { id: string; name: string; ownerName: string; memberCount: number; member: boolean; full: boolean };

/** What an invite link leads to (the join page), without joining. */
export async function peekGroupInvite(userId: string, token: string): Promise<GroupInvite | null> {
  return withUser(
    userId,
    async (tx) => {
      const [g] = await tx<{ id: string; name: string; displayName: string | null; email: string; memberCount: number }[]>`
        SELECT g.id, g.name, u.display_name, u.email, (SELECT count(*) FROM study_group_members m WHERE m.group_id = g.id) AS member_count
        FROM study_groups g JOIN users u ON u.id = g.owner_id WHERE g.invite_token = ${token}`;
      if (!g) return null;
      const n = Number(g.memberCount);
      return { id: g.id, name: g.name, ownerName: publicName(g, "组长"), memberCount: n, member: await isMember(tx, g.id, userId), full: n >= MAX_MEMBERS };
    },
    { readOnly: true },
  );
}

export async function joinGroup(userId: string, token: string) {
  const joined = await withUser(userId, async (tx) => {
    const [g] = await tx<{ id: string; ownerId: string }[]>`SELECT id, owner_id FROM study_groups WHERE invite_token = ${token}`;
    if (!g) throw new ActionFailure("NOT_FOUND", "邀请链接无效或已被组长关闭，请向组长要一个新的。");
    if (await isMember(tx, g.id, userId)) return { id: g.id, others: [] as string[] };
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM study_group_members WHERE group_id = ${g.id}`;
    if (Number(n) >= MAX_MEMBERS) throw new ActionFailure("LIMIT", `这个小组已经满 ${MAX_MEMBERS} 人了。`);
    if ((await membershipCount(tx, userId)) >= MAX_GROUPS) throw new ActionFailure("LIMIT", `最多同时加入 ${MAX_GROUPS} 个学习小组。`);
    await tx`INSERT INTO study_group_members (group_id, user_id, joined_at) VALUES (${g.id}, ${userId}, ${tx.now})`;
    const others = await tx<{ userId: string }[]>`SELECT user_id FROM study_group_members WHERE group_id = ${g.id} AND user_id <> ${userId}`;
    return { id: g.id, others: others.map((o) => o.userId) };
  });
  return joined;
}

/** Leaving: the earliest remaining member becomes the owner; the last one out closes the group. */
export async function leaveGroup(userId: string, groupId: string) {
  return withUser(userId, async (tx) => {
    const g = await requireGroup(tx, groupId, userId);
    await tx`DELETE FROM study_group_members WHERE group_id = ${groupId} AND user_id = ${userId}`;
    await settleOwner(tx, g, userId);
  });
}

async function settleOwner(tx: Tx, g: Pick<GroupRow, "id" | "ownerId">, leaving: string) {
  if (g.ownerId !== leaving) return;
  const [next] = await tx<{ userId: string }[]>`
    SELECT user_id FROM study_group_members WHERE group_id = ${g.id} AND user_id <> ${leaving} ORDER BY joined_at, user_id LIMIT 1`;
  if (next) await tx`UPDATE study_groups SET owner_id = ${next.userId}, updated_at = ${tx.now} WHERE id = ${g.id}`;
  else await tx`DELETE FROM study_groups WHERE id = ${g.id}`;
}

/** Before an account is deleted: its groups go on under another member instead of disappearing. */
export async function handOverGroups(tx: Tx, userId: string) {
  const owned = await tx<{ id: string; ownerId: string }[]>`SELECT id, owner_id FROM study_groups WHERE owner_id = ${userId}`;
  await tx`DELETE FROM study_group_members WHERE user_id = ${userId}`;
  for (const g of owned) await settleOwner(tx, g, userId);
}

export async function removeGroupMember(userId: string, groupId: string, memberId: string) {
  return withUser(userId, async (tx) => {
    await requireGroup(tx, groupId, userId, { owner: true });
    if (memberId === userId) throw new ActionFailure("VALIDATION", "组长请用「退出小组」。");
    await tx`DELETE FROM study_group_members WHERE group_id = ${groupId} AND user_id = ${memberId}`;
  });
}

export async function updateGroup(userId: string, groupId: string, input: z.output<typeof groupInput>) {
  return withUser(userId, async (tx) => {
    await requireGroup(tx, groupId, userId, { owner: true });
    await tx`UPDATE study_groups SET name = ${input.name}, weekly_target = ${input.weeklyTarget}, updated_at = ${tx.now} WHERE id = ${groupId}`;
  });
}

/** The invite link: a new one (the old stops working), or closed. */
export async function setGroupInvite(userId: string, groupId: string, open: boolean) {
  return withUser(userId, async (tx) => {
    await requireGroup(tx, groupId, userId, { owner: true });
    const token = open ? newToken() : null;
    await tx`UPDATE study_groups SET invite_token = ${token}, updated_at = ${tx.now} WHERE id = ${groupId}`;
    return { token };
  });
}

export async function deleteGroup(userId: string, groupId: string) {
  return withUser(userId, async (tx) => {
    await requireGroup(tx, groupId, userId, { owner: true });
    const members = await tx<{ userId: string }[]>`SELECT user_id FROM study_group_members WHERE group_id = ${groupId}`;
    await tx`DELETE FROM study_groups WHERE id = ${groupId}`;
    return members.map((m) => m.userId).filter((m) => m !== userId);
  });
}

export async function setGroupNudgesMuted(userId: string, groupId: string, muted: boolean) {
  return withUser(userId, async (tx) => {
    await requireGroup(tx, groupId, userId);
    await tx`UPDATE study_group_members SET nudges_muted = ${muted} WHERE group_id = ${groupId} AND user_id = ${userId}`;
  });
}

/** Ids of a group's members (to refresh their open pages), for one of them. */
export async function groupMemberIds(userId: string, groupId: string) {
  return withUser(
    userId,
    async (tx) => {
      if (!(await isMember(tx, groupId, userId))) return [];
      return (await tx<{ userId: string }[]>`SELECT user_id FROM study_group_members WHERE group_id = ${groupId}`).map((m) => m.userId);
    },
    { readOnly: true },
  );
}

// ---------------------------------------------------------------------------
// 拍一拍
// ---------------------------------------------------------------------------

/** Pushes only in these local hours; otherwise the nudge waits in the notifications. */
const NUDGE_PUSH_HOURS = [8, 22] as const;
const KEEP_NUDGE_DAYS = 30;

/**
 * Reminds a teammate who has not studied today: at most once a day from each member, never to
 * someone who has turned it off. An in-app notification, and a push in the daytime.
 */
export async function nudgeMember(userId: string, groupId: string, toUser: string) {
  if (toUser === userId) throw new ActionFailure("VALIDATION", "不能拍自己。");
  const { group, from } = await withUser(
    userId,
    async (tx) => {
      const g = await requireGroup(tx, groupId, userId);
      if (!(await isMember(tx, groupId, toUser))) throw new ActionFailure("NOT_FOUND", "TA 已经不在这个小组了。");
      const [u] = await tx<{ displayName: string | null; email: string }[]>`SELECT display_name, email FROM users WHERE id = ${userId}`;
      return { group: g, from: publicName(u, "一位队友") };
    },
    { readOnly: true },
  );
  const devices = await withUser(toUser, async (tx) => {
    const [m] = await tx<{ nudgesMuted: boolean }[]>`SELECT nudges_muted FROM study_group_members WHERE group_id = ${groupId} AND user_id = ${toUser}`;
    if (!m || m.nudgesMuted) throw new ActionFailure("FORBIDDEN", "TA 关闭了这个小组的拍一拍。");
    const [p] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`;
    const tz = p?.timezone ?? "Asia/Shanghai";
    const day = localDateKey(tx.now, tz);
    const [studied] = await tx`SELECT 1 FROM activity_days WHERE ${tx.owner()} AND day = ${day} AND count > 0`;
    if (studied) throw new ActionFailure("CONFLICT", "TA 今天已经学过了。");
    const claimed = await tx`
      INSERT INTO study_group_nudges (group_id, from_user, to_user, day, created_at)
      VALUES (${groupId}, ${userId}, ${toUser}, ${day}, ${tx.now}) ON CONFLICT (group_id, from_user, to_user, day) DO NOTHING`;
    if (!claimed.count) throw new ActionFailure("CONFLICT", "今天已经拍过 TA 了，明天再来。");
    await tx`DELETE FROM study_group_nudges WHERE group_id = ${groupId} AND created_at < ${new Date(tx.now.getTime() - KEEP_NUDGE_DAYS * 86400_000)}`;
    await notify(tx, toUser, {
      kind: "group",
      title: `${from} 拍了拍你`,
      body: `「${group.name}」的队友在等你今天的一次学习，做几道题就好。`,
      href: `/groups/${groupId}`,
    });
    const { hour } = zonedTime(tx.now, tz);
    if (hour < NUDGE_PUSH_HOURS[0] || hour >= NUDGE_PUSH_HOURS[1]) return [];
    return tx<{ id: string; endpoint: string }[]>`SELECT id, endpoint FROM push_subscriptions WHERE ${tx.owner()}`;
  });
  if (devices.length) await pushToDevices(toUser, devices).catch((err) => console.error("nudge push failed", err));
  return { pushed: devices.length > 0 };
}
