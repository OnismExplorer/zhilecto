import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { shiftDay } from "@/features/engagement/streak";
import { reminderSummary } from "@/features/engagement/reminders";
import { listNotifications } from "@/features/notifications/service";
import {
  createGroup,
  deleteGroup,
  groupBoard,
  handOverGroups,
  joinGroup,
  leaveGroup,
  listGroups,
  nudgeMember,
  peekGroupInvite,
  removeGroupMember,
  setGroupInvite,
  setGroupNudgesMuted,
  updateGroup,
} from "@/features/groups/service";
import { weekCount } from "@/features/groups/together";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const DAY = 86400_000;
const today = () => localDateKey(new Date(), "UTC");

async function user(label: string) {
  const id = await createUser(label);
  await withUser(id, (tx) => tx`UPDATE profiles SET timezone = 'UTC' WHERE ${tx.owner()}`);
  return id;
}

async function studied(u: string, days: Record<number, number>, rest: number[] = []) {
  await withUser(u, async (tx) => {
    for (const [ago, count] of Object.entries(days)) await tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u}, ${shiftDay(today(), Number(ago))}, ${count})`;
    for (const ago of rest) await tx`INSERT INTO rest_days (owner_id, day) VALUES (${u}, ${shiftDay(today(), ago)})`;
  });
}

const tokenOf = async (owner: string, groupId: string) => (await groupBoard(owner, groupId))!.inviteToken!;

describe("学习小组", () => {
  it("joins by invite link up to six people, and only members see the group", async () => {
    const [owner, ...others] = await Promise.all(["owner", "a", "b", "c", "d", "e", "f"].map(user));
    const { id } = await createGroup(owner, { name: "秋招互助", weeklyTarget: 30 });
    const token = await tokenOf(owner, id);

    expect(await peekGroupInvite(others[0], token)).toMatchObject({ id, name: "秋招互助", memberCount: 1, member: false, full: false });
    expect(await groupBoard(others[0], id)).toBeNull();
    for (const u of others.slice(0, 5)) await joinGroup(u, token);
    // Joining twice is harmless; the seventh person is turned away.
    await joinGroup(others[0], token);
    await expect(joinGroup(others[5], token)).rejects.toMatchObject({ code: "LIMIT" });
    expect(await peekGroupInvite(others[5], token)).toMatchObject({ memberCount: 6, full: true });
    expect((await listGroups(others[0])).map((g) => [g.name, g.memberCount, g.isOwner])).toEqual([["秋招互助", 6, false]]);

    // Owner only: settings, the invite link, removing members.
    await expect(updateGroup(others[0], id, { name: "改名", weeklyTarget: 10 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setGroupInvite(others[0], id, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(removeGroupMember(others[0], id, others[1])).rejects.toMatchObject({ code: "FORBIDDEN" });
    await removeGroupMember(owner, id, others[4]);
    expect(await groupBoard(others[4], id)).toBeNull();

    // A new link: the old one stops working; a closed one lets nobody in.
    const { token: fresh } = await setGroupInvite(owner, id, true);
    expect(await peekGroupInvite(others[5], token)).toBeNull();
    await joinGroup(others[5], fresh!);
    await setGroupInvite(owner, id, false);
    expect(await peekGroupInvite(others[4], fresh!)).toBeNull();
    await expect(joinGroup(others[4], fresh!)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("counts days studied together, this week's goal and who is resting", async () => {
    const [a, b, c, d] = await Promise.all(["a", "b", "c", "d"].map(user));
    const { id } = await createGroup(a, { name: "四人组", weeklyTarget: 30 });
    const token = await tokenOf(a, id);
    for (const u of [b, c, d]) await joinGroup(u, token);
    // Together for ten days already.
    const joined = new Date(Date.now() - 10 * DAY);
    await withAdmin(async (tx) => {
      await tx`UPDATE study_groups SET created_at = ${joined} WHERE id = ${id}`;
      await tx`UPDATE study_group_members SET joined_at = ${joined} WHERE group_id = ${id}`;
    });
    // a's own streak began before the group (days -4 to -14): shown in full, not cut at the joining day.
    const aDays: Record<number, number> = { 0: 5, [-1]: 2, [-2]: 1 };
    for (let i = 4; i <= 14; i++) aDays[-i] = 1;
    await studied(a, aDays, [-3]);
    await studied(b, { 0: 3, [-1]: 1, [-3]: 4 });
    await studied(c, { [-2]: 2 });

    const board = (await groupBoard(a, id))!;
    // Two of four each day (the 休息卡 covering a's day -3), not on day -4.
    expect(board.together).toEqual({ streak: 4, studiedToday: 2, neededToday: 2, present: 4 });
    const counts = (m: Record<number, number>) => new Map(Object.entries(m).map(([k, v]) => [shiftDay(today(), Number(k)), v]));
    const done = [counts(aDays), counts({ 0: 3, [-1]: 1, [-3]: 4 }), counts({ [-2]: 2 })].reduce((s, m) => s + weekCount(m, today()), 0);
    // d has not studied in a week: resting, left out of the target.
    expect(board.goal).toMatchObject({ target: 90, active: 3, done });
    const row = (u: string) => board.members.find((m) => m.userId === u)!;
    expect(row(a)).toMatchObject({ isMe: true, isOwner: true, studiedToday: true, today: 5, streak: 14, canNudge: false });
    expect(row(b)).toMatchObject({ studiedToday: true, streak: 2, canNudge: false });
    expect(row(c)).toMatchObject({ studiedToday: false, streak: 0, resting: false, canNudge: true });
    expect(row(d)).toMatchObject({ studiedToday: false, resting: true, canNudge: true });
    // Only totals: no question, answer or rating in what a teammate gets.
    // Without a 昵称: 成员 N (in joining order), never a part of the email address.
    await withAdmin((tx) => tx`UPDATE users SET display_name = '阿强' WHERE id = ${a}`);
    const named = (await groupBoard(b, id))!.members;
    expect(named.map((m) => m.name)).toEqual(named.map((m, i) => (m.userId === a ? "阿强" : `成员 ${i + 1}`)));
    expect(named.some((m) => m.name.includes("@") || m.name.includes("test.local"))).toBe(false);
    expect(Object.keys(row(b)).sort()).toEqual(["canNudge", "isMe", "isOwner", "name", "nudgedToday", "resting", "streak", "studiedToday", "today", "userId", "week"]);
  });

  it("拍一拍: once a day, not to someone who studied or turned it off, and the push says who", async () => {
    const [a, b, c] = await Promise.all(["a", "b", "c"].map(user));
    const { id } = await createGroup(a, { name: "三人行", weeklyTarget: 20 });
    const token = await tokenOf(a, id);
    await joinGroup(b, token);
    await joinGroup(c, token);
    await studied(b, { 0: 1 });

    await nudgeMember(a, id, c);
    await expect(nudgeMember(a, id, c)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(nudgeMember(a, id, b)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(nudgeMember(a, id, a)).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await groupBoard(a, id))!.members.find((m) => m.userId === c)).toMatchObject({ nudgedToday: true, canNudge: false });

    const [note] = (await withUser(c, (tx) => listNotifications(tx))).rows;
    expect(note).toMatchObject({ kind: "group", href: `/groups/${id}` });
    expect(note.title).toMatch(/拍了拍你$/);
    const summary = await withUser(c, (tx) => reminderSummary(tx, c));
    expect(summary).toMatchObject({ url: `/groups/${id}` });
    expect(summary!.title).toMatch(/拍了拍你$/);

    // b may still nudge c (once from each teammate), unless c turns it off.
    await setGroupNudgesMuted(c, id, true);
    await expect(nudgeMember(b, id, c)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await groupBoard(b, id))!.members.find((m) => m.userId === c)!.canNudge).toBe(false);
    // Outsiders cannot nudge anyone.
    const outsider = await user("x");
    await expect(nudgeMember(outsider, id, c)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("hands the group over when its owner leaves or deletes the account, and closes it with the last member", async () => {
    const [a, b, c] = await Promise.all(["a", "b", "c"].map(user));
    const { id } = await createGroup(a, { name: "交接", weeklyTarget: 30 });
    const token = await tokenOf(a, id);
    await joinGroup(b, token);
    await joinGroup(c, token);

    await leaveGroup(a, id);
    expect((await groupBoard(b, id))!.isOwner).toBe(true);
    await withAdmin(async (tx) => {
      await handOverGroups(tx, b);
      await tx`DELETE FROM users WHERE id = ${b}`;
    });
    const left = (await groupBoard(c, id))!;
    expect(left.isOwner).toBe(true);
    expect(left.members.map((m) => m.userId)).toEqual([c]);
    await leaveGroup(c, id);
    expect(await withAdmin((tx) => tx`SELECT id FROM study_groups WHERE id = ${id}`)).toHaveLength(0);

    // Dissolving: everyone else is told to refresh; the group is gone for all.
    const { id: other } = await createGroup(a, { name: "解散", weeklyTarget: 30 });
    await joinGroup(c, await tokenOf(a, other));
    await expect(deleteGroup(c, other)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await deleteGroup(a, other)).toEqual([c]);
    expect(await groupBoard(c, other)).toBeNull();
  });
});
