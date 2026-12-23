import { timingSafeEqual } from "node:crypto";
import { jsonError } from "@/lib/http";
import { runReminders } from "@/features/engagement/reminders";
import { runWinback } from "@/features/engagement/winback";
import { runWeeklyNotices } from "@/features/engagement/weekly";
import { checkErrorBurst } from "@/features/admin/error-alerts";
import { pruneAudit } from "@/features/admin/audit";
import { purgeExpiredTrash } from "@/features/trash/service";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * One pass of the scheduler (called by the server itself, or an external cron): study reminders,
 * 唤回提醒 for those away for days, 小组周报 and 每周挑战提醒,
 * the check that emails administrators when server errors pile up, and dropping audit log entries
 * past the site's retention and items past their time in the trash.
 */
export async function POST(request: Request) {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const allowed = [process.env.ZL_INTERNAL_CRON_SECRET, process.env.CRON_SECRET].filter((s): s is string => !!s && s.length >= 16);
  if (!token || !allowed.some((s) => same(s, token))) return jsonError(401, "UNAUTHENTICATED", "未授权。");
  const sent = await runReminders();
  let winback = null;
  try {
    winback = await runWinback();
  } catch (err) {
    console.error("winback reminders failed", err);
  }
  let weekly = null;
  try {
    weekly = await runWeeklyNotices();
  } catch (err) {
    console.error("weekly notices failed", err);
  }
  let alert = null;
  try {
    alert = await checkErrorBurst();
  } catch (err) {
    console.error("error alert check failed", err);
  }
  let pruned = null;
  try {
    pruned = await pruneAudit();
  } catch (err) {
    console.error("audit log pruning failed", err);
  }
  let trash = null;
  try {
    trash = await purgeExpiredTrash();
  } catch (err) {
    console.error("emptying the trash failed", err);
  }
  return Response.json({ ok: true, sent, winback, weekly, alert, pruned, trash });
}
