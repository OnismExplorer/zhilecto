import "server-only";
import { z } from "zod";
import { withAdmin, type Tx } from "@/lib/db";
import { actionMail, mailConfigured, mailLink, sendMail, type Message } from "@/lib/mail";
import { audit } from "@/features/admin/audit";
import { requireAdminActor } from "@/features/admin/actor";
import { emailsWithPermission } from "@/features/admin/roles";
import { isPlaceholderEmail } from "@/features/auth/email-change";
import { BACKUP_JOB, type JobRun } from "./jobs";

/**
 * Whether database backups (npm run db:backup) still happen. The script records every run; when
 * the last good one is older than the site's limit, or the last run failed, those who can see the
 * system status are emailed, at most once a day. A site that has never recorded a backup is only
 * told on the status page: it may well back up some other way.
 */
export const BACKUP_ALERT_CHOICES = [0, 24, 48, 72, 168, 744] as const;
const COOLDOWN_MS = 24 * 3600_000;

export type BackupState = {
  /** none: never recorded; ok; failed: the last run did; overdue: the last good one is too old. */
  state: "none" | "ok" | "failed" | "overdue";
  last: JobRun | null;
  alertHours: number;
};

export async function backupState(tx: Tx, now = tx.now): Promise<BackupState> {
  const [s] = await tx<{ backupAlertHours: number }[]>`SELECT backup_alert_hours FROM system_settings WHERE id = 1`;
  const [row] = await tx<JobRun[]>`SELECT name, started_at, duration_ms, ok, ok_at, error, detail FROM system_jobs WHERE name = ${BACKUP_JOB}`;
  const alertHours = Number(s?.backupAlertHours ?? 0);
  if (!row) return { state: "none", last: null, alertHours };
  const last = { ...row, ok: !!row.ok, startedAt: new Date(row.startedAt), okAt: row.okAt ? new Date(row.okAt) : null };
  const overdue = alertHours > 0 && (!last.okAt || now.getTime() - last.okAt.getTime() > alertHours * 3600_000);
  return { state: !last.ok ? "failed" : overdue ? "overdue" : "ok", last, alertHours };
}

export async function saveBackupAlert(adminId: string, hours: unknown) {
  const value = z.union(BACKUP_ALERT_CHOICES.map((h) => z.literal(h)) as never).parse(hours) as number;
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "settings.manage");
    const [{ backupAlertHours: before }] = await tx<{ backupAlertHours: number }[]>`SELECT backup_alert_hours FROM system_settings WHERE id = 1`;
    if (Number(before) === value) return;
    await tx`UPDATE system_settings SET backup_alert_hours = ${value} WHERE id = 1`;
    await audit(tx, actor, "backup.alert", { label: "备份提醒" }, { from: Number(before), to: value });
  });
}

const when = (d: Date | null) => (d ? d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" }) : "没有记录");

function alertMessage(to: string, b: BackupState): Message {
  const failed = b.state === "failed";
  return actionMail({
    to,
    subject: failed ? "知拾：最近一次数据库备份失败" : `知拾：超过 ${b.alertHours} 小时没有新的数据库备份`,
    heading: failed ? "数据库备份失败" : "数据库备份已中断",
    lines: [
      `最近一次成功的备份：${when(b.last?.okAt ?? null)}（北京时间）。`,
      ...(failed && b.last?.error ? [`失败原因：${b.last.error.slice(0, 300)}`] : ["请检查执行 npm run db:backup 的定时任务是否还在运行。"]),
      "恢复正常之前，每天提醒一次。",
    ],
    action: "查看系统状态",
    href: mailLink("/admin/system"),
    note: "你收到这封邮件，是因为你是这个知拾站点能查看系统状态的管理员。提醒时间可以在「系统状态 → 备份」里修改或关闭。",
  });
}

/** One check by the scheduler; returns what was sent (null when nothing was due). */
export async function checkBackup({ send = sendMail, now }: { send?: (m: Message) => Promise<unknown>; now?: Date } = {}) {
  if (!mailConfigured()) return null;
  const due = await withAdmin(async (tx) => {
    const at = now ?? tx.now;
    const [s] = await tx<{ backupAlertAt: Date | null }[]>`SELECT backup_alert_at FROM system_settings WHERE id = 1${tx.forUpdate()}`;
    const previous = s?.backupAlertAt ? new Date(s.backupAlertAt) : null;
    if (previous && at.getTime() - previous.getTime() < COOLDOWN_MS) return null;
    const state = await backupState(tx, at);
    if (state.alertHours === 0 || state.state === "ok" || state.state === "none") return null;
    const recipients = (await emailsWithPermission(tx, "system.view")).filter((e) => !isPlaceholderEmail(e));
    if (!recipients.length) return null;
    await tx`UPDATE system_settings SET backup_alert_at = ${at} WHERE id = 1`;
    return { state, recipients, previous, claimedAt: at };
  });
  if (!due) return null;
  let sent = 0;
  for (const to of due.recipients) {
    try {
      await send(alertMessage(to, due.state));
      sent++;
    } catch (err) {
      console.error("backup alert mail failed", err);
    }
  }
  // Nobody heard about it: let the next check try again (unless another process claimed since).
  if (!sent) await withAdmin((tx) => tx`UPDATE system_settings SET backup_alert_at = ${due.previous} WHERE id = 1 AND backup_alert_at = ${due.claimedAt}`);
  return { state: due.state.state, sent, recipients: due.recipients.length };
}
