import "server-only";
import { system, withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { notify } from "@/features/notifications/service";
import { groupDigest } from "@/features/groups/service";
import { challengeTracks, currentWeek } from "@/features/challenges/service";
import { CHALLENGE_TZ, weekEnd } from "@/features/challenges/rules";
import { shiftDay, weekStart } from "./streak";
import { pushToDevices, reminderDue } from "./reminders";

/**
 * Weekly notes, in each person's reminder hour (20:00 unless chosen otherwise):
 *
 * - 小组周报 (Monday, local): for each study group, last week's team goal and the together
 *   streak. An in-app notification; off with 设置 → 每日提醒 → 小组周报.
 * - 每周挑战提醒: on the challenge's Monday, to those who did last week's and not this one yet
 *   ("本周挑战更新了"); on its Sunday, to those who took part in the last four weeks and not this
 *   one ("今晚截止"). In-app, and a push to devices unless the daily reminder already goes there.
 *   Off with 设置 → 每日提醒 → 每周挑战提醒.
 *
 * Each is claimed in the profile first, so several app instances never send one twice.
 */

const CHALLENGE_ACTIVE_WEEKS = 4;

export const CHALLENGE_NOTICE = {
  1: { title: "本周挑战更新了", body: "5 道新题，15 分钟。上周你做过，这周再来试试？" },
  2: { title: "本周挑战今晚截止", body: "还没做的话，花 15 分钟试试；错过了之后也能补做，只是不参与比较。" },
} as const;

type Profile = {
  timezone: string;
  reminderEnabled: boolean;
  reminderTime: string;
  groupDigestEnabled: boolean;
  groupDigestWeek: string | null;
  challengeReminderEnabled: boolean;
  challengeReminded: string | null;
};

export async function runWeeklyNotices(now = new Date()): Promise<{ digests: number; challenge: number }> {
  const users = await system()<{ id: string }[]>`SELECT id FROM users WHERE disabled_at IS NULL ORDER BY id`;
  const week = currentWeek(now);
  const challengeDay = localDateKey(now, CHALLENGE_TZ);
  const stage = challengeDay === week ? 1 : challengeDay === weekEnd(week) ? 2 : 0;
  let digests = 0;
  let challenge = 0;
  for (const u of users) {
    const due = await withUser(u.id, async (tx) => {
      const [p] = await tx<Profile[]>`
        SELECT timezone, reminder_enabled, reminder_time, group_digest_enabled, group_digest_week, challenge_reminder_enabled, challenge_reminded
        FROM profiles WHERE ${tx.owner()}`;
      if (!p || !reminderDue(now, p.timezone, p.reminderTime, null).due) return null;
      const today = localDateKey(now, p.timezone);
      const out = { groups: [] as string[], push: null as { id: string; endpoint: string }[] | null };

      // 小组周报: Mondays, local time.
      if (p.groupDigestEnabled && weekStart(today) === today && p.groupDigestWeek !== today) {
        const groups = await tx<{ groupId: string }[]>`SELECT group_id FROM study_group_members WHERE user_id = ${u.id} ORDER BY joined_at`;
        if (groups.length) {
          const claimed = await tx`
            UPDATE profiles SET group_digest_week = ${today}
            WHERE ${tx.owner()} AND (group_digest_week IS NULL OR group_digest_week <> ${today})`;
          if (claimed.count) out.groups = groups.map((g) => g.groupId);
        }
      }

      // 每周挑战提醒.
      const mark = `${week}:${stage}`;
      if (stage && p.challengeReminderEnabled && p.challengeReminded !== mark && !(stage === 1 && p.challengeReminded === `${week}:2`)) {
        const [started] = await tx`SELECT 1 FROM challenge_entries WHERE user_id = ${u.id} AND week = ${week}`;
        const [active] = started
          ? []
          : stage === 1
            ? await tx`SELECT 1 FROM challenge_entries WHERE user_id = ${u.id} AND week = ${shiftDay(week, -7)} AND submitted_at IS NOT NULL`
            : await tx`SELECT 1 FROM challenge_entries WHERE user_id = ${u.id} AND week < ${week} AND week >= ${shiftDay(week, -7 * CHALLENGE_ACTIVE_WEEKS)}`;
        if (active && (await challengeTracks(tx)).length) {
          const claimed = await tx`
            UPDATE profiles SET challenge_reminded = ${mark}
            WHERE ${tx.owner()} AND (challenge_reminded IS NULL OR challenge_reminded <> ${mark})`;
          if (claimed.count) {
            await notify(tx, u.id, { kind: "challenge", ...CHALLENGE_NOTICE[stage as 1 | 2], href: "/challenge" });
            const devices = await tx<{ id: string; endpoint: string }[]>`SELECT id, endpoint FROM push_subscriptions WHERE ${tx.owner()}`;
            // The daily reminder goes out in the same hour; its devices get the note in the app only.
            out.push = p.reminderEnabled ? [] : devices;
          }
        }
      }
      return out;
    });
    if (!due) continue;
    if (due.push) {
      challenge++;
      if (due.push.length) await pushToDevices(u.id, due.push).catch((err) => console.error("challenge reminder push failed", err));
    }
    for (const groupId of due.groups) {
      const d = await groupDigest(u.id, groupId).catch(() => null);
      if (!d) continue;
      await withUser(u.id, (tx) =>
        notify(tx, u.id, {
          kind: "group",
          title: d.met ? `「${d.name}」上周的合作目标完成了` : `「${d.name}」上周一起完成 ${d.done} / ${d.target} 次`,
          body: d.streak > 0 ? `一起连续 ${d.streak} 天，这周继续。` : "这周一起把连续接上吧。",
          href: `/groups/${d.id}`,
        }),
      );
      digests++;
    }
  }
  return { digests, challenge };
}

/** Settings: 小组周报 and 每周挑战提醒 on or off. */
export async function setWeeklyNotices(userId: string, v: { groupDigest?: boolean; challengeReminder?: boolean }) {
  await withUser(userId, async (tx) => {
    if (v.groupDigest !== undefined) await tx`UPDATE profiles SET group_digest_enabled = ${v.groupDigest}, updated_at = ${tx.now} WHERE ${tx.owner()}`;
    if (v.challengeReminder !== undefined) await tx`UPDATE profiles SET challenge_reminder_enabled = ${v.challengeReminder}, updated_at = ${tx.now} WHERE ${tx.owner()}`;
  });
}
