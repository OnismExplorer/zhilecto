import { timingSafeEqual } from "node:crypto";
import { jsonError } from "@/lib/http";
import { currentMaintenance } from "@/lib/maintenance";
import { runReminders } from "@/features/engagement/reminders";
import { runWinback } from "@/features/engagement/winback";
import { runWeeklyNotices } from "@/features/engagement/weekly";
import { runInterviewReminders } from "@/features/jobs/reminders";
import { checkErrorBurst } from "@/features/admin/error-alerts";
import { pruneAudit } from "@/features/admin/audit";
import { checkBackup } from "@/features/system/backup-monitor";
import { runJob } from "@/features/system/jobs";
import { purgeExpiredTrash } from "@/features/trash/service";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * One pass of the scheduler (called by the server itself, or an external cron): study reminders,
 * 唤回提醒 for those away for days, 小组周报 and 每周挑战提醒, 面试提醒,
 * the checks that email administrators when server errors pile up or backups stop, and dropping audit log entries
 * past the site's retention and items past their time in the trash. Under maintenance only the checks run.
 */
export async function POST(request: Request) {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const allowed = [process.env.ZL_INTERNAL_CRON_SECRET, process.env.CRON_SECRET].filter((s): s is string => !!s && s.length >= 16);
  if (!token || !allowed.some((s) => same(s, token))) return jsonError(401, "UNAUTHENTICATED", "未授权。");
  // 维护模式: nobody is called back to a site that cannot be used, and nothing is deleted.
  if (await currentMaintenance()) {
    const alert = await runJob("errors", checkErrorBurst);
    const backup = await runJob("backup_check", checkBackup);
    return Response.json({ ok: true, maintenance: true, alert, backup });
  }
  // One after the other, each on its own: a failure is recorded (后台 → 系统状态) and the rest run.
  const sent = await runJob("reminders", runReminders);
  const winback = await runJob("winback", runWinback);
  const weekly = await runJob("weekly", runWeeklyNotices);
  const interviews = await runJob("interviews", runInterviewReminders);
  const alert = await runJob("errors", checkErrorBurst);
  const backup = await runJob("backup_check", checkBackup);
  const pruned = await runJob("audit", pruneAudit);
  const trash = await runJob("trash", purgeExpiredTrash);
  return Response.json({ ok: true, sent, winback, weekly, interviews, alert, backup, pruned, trash });
}
