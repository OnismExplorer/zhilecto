import "server-only";
import { withAdmin } from "@/lib/db";
import { actionMail, mailConfigured, mailLink, sendMail, type Message } from "@/lib/mail";
import { isPlaceholderEmail } from "@/features/auth/email-change";
import { emailsWithPermission } from "./roles";

/**
 * Emails the administrators when server errors pile up, so a broken deployment does not wait for
 * someone to open the error log. Checked by the scheduler (/api/cron/reminders, every five
 * minutes): when at least ERROR_ALERT_THRESHOLD server errors (default 10; 0 turns this off)
 * were logged in the last 15 minutes, every enabled administrator who can see the error log
 * (errors.view) gets one summary. At most one
 * message an hour, claimed in the database so several app processes do not all send it. CSP reports are left out — any browser can post them.
 */
export const ALERT_WINDOW_MS = 15 * 60_000;
export const ALERT_COOLDOWN_MS = 60 * 60_000;
const DEFAULT_THRESHOLD = 10;
const TOP = 5;

export function alertThreshold() {
  const raw = process.env.ERROR_ALERT_THRESHOLD?.trim();
  if (!raw) return DEFAULT_THRESHOLD;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_THRESHOLD;
}

/** Whether alerts can go out at all, and when the last one went (the error log page). */
export async function alertStatus() {
  const threshold = alertThreshold();
  const [row] = await withAdmin((tx) => tx<{ errorAlertAt: Date | null }[]>`SELECT error_alert_at FROM system_settings WHERE id = 1`);
  return { enabled: threshold > 0 && mailConfigured(), mail: mailConfigured(), threshold, lastAt: row?.errorAlertAt ? new Date(row.errorAlertAt) : null };
}

type Burst = { total: number; since: Date; groups: { message: string; n: number }[]; recipients: string[]; previous: Date | null; claimedAt: Date };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function alertMessage(to: string, burst: Burst, threshold: number): Message {
  const minutes = Math.max(1, Math.round((burst.claimedAt.getTime() - burst.since.getTime()) / 60_000));
  return actionMail({
    to,
    subject: `知拾：${minutes} 分钟内出现 ${burst.total} 个服务器错误`,
    heading: "服务器错误明显增多",
    lines: [
      `过去 ${minutes} 分钟内，服务器记录了 ${burst.total} 个错误（提醒阈值为 ${threshold} 个）。出现最多的是：`,
      ...burst.groups.map((g) => `${g.n} 次 · ${clip(g.message, 160)}`),
      "接下来一小时内不会再发送提醒；之后仍有错误会再次提醒。",
    ],
    action: "查看错误日志",
    href: mailLink("/admin/errors?kind=server"),
    note: "你收到这封邮件，是因为你是这个知拾站点能查看错误日志的管理员。部署时设置 ERROR_ALERT_THRESHOLD=0 可以关闭这类提醒。",
  });
}

/**
 * One check. Returns what was sent (null when nothing was due). When no message at all could be
 * sent, the claim is released so the next check tries again.
 */
export async function checkErrorBurst({ send = sendMail }: { send?: (m: Message) => Promise<unknown> } = {}) {
  const threshold = alertThreshold();
  if (threshold === 0 || !mailConfigured()) return null;
  const burst = await withAdmin(async (tx): Promise<Burst | null> => {
    const [settings] = await tx<{ errorAlertAt: Date | null }[]>`SELECT error_alert_at FROM system_settings WHERE id = 1${tx.forUpdate()}`;
    const previous = settings?.errorAlertAt ? new Date(settings.errorAlertAt) : null;
    const now = tx.now;
    if (previous && now.getTime() - previous.getTime() < ALERT_COOLDOWN_MS) return null;
    // The cooldown is longer than the window, so errors already reported are never counted again.
    const since = new Date(now.getTime() - ALERT_WINDOW_MS);
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM server_errors WHERE kind = 'server' AND occurred_at > ${since}`;
    const total = Number(n);
    if (total < threshold) return null;
    const recipients = (await emailsWithPermission(tx, "errors.view")).filter((e) => !isPlaceholderEmail(e));
    if (!recipients.length) return null;
    const groups = await tx<{ message: string; n: number }[]>`
      SELECT message, count(*) AS n FROM server_errors WHERE kind = 'server' AND occurred_at > ${since}
      GROUP BY message ORDER BY count(*) DESC, message LIMIT ${TOP}`;
    await tx`UPDATE system_settings SET error_alert_at = ${now} WHERE id = 1`;
    return { total, since, groups: groups.map((g) => ({ message: g.message, n: Number(g.n) })), recipients, previous, claimedAt: now };
  });
  if (!burst) return null;
  let sent = 0;
  for (const to of burst.recipients) {
    try {
      await send(alertMessage(to, burst, threshold));
      sent++;
    } catch (err) {
      console.error("error alert mail failed", err);
    }
  }
  if (sent === 0) {
    // Nobody heard about it: let the next check try again (unless another process claimed since).
    await withAdmin((tx) => tx`UPDATE system_settings SET error_alert_at = ${burst.previous} WHERE id = 1 AND error_alert_at = ${burst.claimedAt}`);
  }
  return { errors: burst.total, sent, recipients: burst.recipients.length };
}
