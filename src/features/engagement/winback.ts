import "server-only";
import { system, withUser } from "@/lib/db";
import { actionMail, mailConfigured, mailLink, sendMail, type Message } from "@/lib/mail";
import { z } from "zod";
import { signLink, verifyLink } from "@/lib/secret-box";
import { localDateKey } from "@/lib/time";
import { comeback, dayDiff, lastStudyDay, WINBACK_DAYS, winbackStageDue, type Comeback } from "./absence";
import { comebackLine, pushToDevices, reminderDue } from "./reminders";

/**
 * 唤回提醒: someone who stopped studying hears from 知拾 at most three times — after 3, 7 and 14
 * days away — and then not again until they study once more (a new last study day starts the
 * count over). Sent in the user's reminder hour (20:00 unless chosen otherwise).
 *
 * - Accounts whose daily reminders already reach a device are left to those (the daily message
 *   then greets them with 好久不见 itself), so nobody gets two notifications a day.
 * - Otherwise: a push to the devices with notifications on, or else an email (when the site
 *   sends mail and the address can receive it), with a one-click unsubscribe.
 * - Off with 设置 → 每日提醒 → 久未学习时提醒我, or the email's unsubscribe link.
 */
export const UNSUBSCRIBE_PURPOSE = "winback";

/** Addresses that cannot receive mail (GitHub's private-email placeholder). */
const undeliverable = (email: string) => /@users\.noreply\.github\.com$/i.test(email);

const link = z.object({ u: z.uuid(), s: z.string().min(16).max(64) });

/** A signed unsubscribe link (no sign-in needed): the account it belongs to, if genuine. */
export function validUnsubscribe(input: { u?: unknown; s?: unknown }): string | null {
  const r = link.safeParse(input);
  return r.success && verifyLink(UNSUBSCRIBE_PURPOSE, r.data.u, r.data.s) ? r.data.u : null;
}

export function unsubscribeLinks(userId: string) {
  const q = `u=${encodeURIComponent(userId)}&s=${signLink(UNSUBSCRIBE_PURPOSE, userId)}`;
  return { page: mailLink(`/unsubscribe?${q}`), oneClick: mailLink(`/api/unsubscribe?${q}`) };
}

export function winbackMail(to: string, userId: string, stage: number, c: Comeback): Message {
  const last = stage >= WINBACK_DAYS.length;
  const line = comebackLine(c);
  const links = unsubscribeLinks(userId);
  const message = actionMail({
    to,
    subject: `${last ? "最后一次提醒：" : ""}${line.title}`,
    heading: c.fading ? `${c.daysAway} 天没见，有 ${c.fading} 道题快要忘了` : `${c.daysAway} 天没见了`,
    lines: c.fading
      ? ["按记忆曲线，复习过的题正在慢慢淡忘；现在拾回来，只要几分钟。最该先看的几道：", ...c.prompts.map((p) => `· ${p}`)]
      : ["今天花几分钟复习一下，把学习的节奏接上。"],
    action: c.ids.length ? `回来做 ${c.ids.length} 道` : "回到知拾",
    href: mailLink("/today"),
    note: `${last ? "这是这一轮的最后一封提醒，之后不再发送，直到你下次回来学习。" : `知拾只会在你离开 ${WINBACK_DAYS.join("、")} 天时各提醒一次。`}不想再收到这类邮件：${links.page}`,
  });
  return { ...message, headers: { "List-Unsubscribe": `<${links.oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } };
}

type Due = { stage: number; lastDay: string; devices: { id: string; endpoint: string }[]; email: string | null; comeback: Comeback };

/** One pass (with the reminders): sends what is due and returns how many messages went out. */
export async function runWinback(now = new Date(), { send = sendMail }: { send?: (m: Message) => Promise<unknown> } = {}): Promise<number> {
  const users = await system()<{ id: string; email: string }[]>`SELECT id, email FROM users WHERE disabled_at IS NULL ORDER BY id`;
  const mail = mailConfigured();
  let sent = 0;
  for (const u of users) {
    const due = await withUser(u.id, async (tx): Promise<Due | null> => {
      const [p] = await tx<{ timezone: string; reminderEnabled: boolean; reminderTime: string; winbackEnabled: boolean; winbackStage: number; winbackFor: string | null }[]>`
        SELECT timezone, reminder_enabled, reminder_time, winback_enabled, winback_stage, winback_for FROM profiles WHERE ${tx.owner()}`;
      if (!p || !p.winbackEnabled) return null;
      const lastDay = await lastStudyDay(tx);
      if (!lastDay) return null;
      const stage = winbackStageDue(dayDiff(lastDay, localDateKey(now, p.timezone)), p.winbackFor === lastDay ? Number(p.winbackStage) : 0);
      if (!stage || !reminderDue(now, p.timezone, p.reminderTime, null).due) return null;
      const devices = await tx<{ id: string; endpoint: string }[]>`SELECT id, endpoint FROM push_subscriptions WHERE ${tx.owner()}`;
      if (p.reminderEnabled && devices.length) return null;
      const email = !devices.length && mail && !undeliverable(u.email) ? u.email : null;
      if (!devices.length && !email) return null;
      const c = await comeback(tx, p.timezone, 3, now);
      if (!c) return null;
      // Claimed in the database, so several app instances never send the same message twice.
      const claimed = await tx`
        UPDATE profiles SET winback_stage = ${stage}, winback_for = ${lastDay}
        WHERE ${tx.owner()} AND winback_enabled = ${true} AND (winback_for IS NULL OR winback_for <> ${lastDay} OR winback_stage < ${stage})`;
      return claimed.count ? { stage, lastDay, devices, email, comeback: c } : null;
    });
    if (!due) continue;
    if (due.devices.length) sent += (await pushToDevices(u.id, due.devices)) > 0 ? 1 : 0;
    else if (due.email) {
      try {
        await send(winbackMail(due.email, u.id, due.stage, due.comeback));
        sent++;
      } catch (err) {
        console.error("winback mail failed", err);
      }
    }
  }
  return sent;
}

/** Turns 唤回提醒 off (settings, or the email's unsubscribe link). */
export async function setWinback(userId: string, enabled: boolean) {
  await withUser(userId, (tx) => tx`UPDATE profiles SET winback_enabled = ${enabled}, updated_at = ${tx.now} WHERE ${tx.owner()}`);
}
