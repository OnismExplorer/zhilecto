import { withUser } from "@/lib/db";
import { PRIVATE_HEADERS, routeUser } from "@/lib/http";
import { reminderSummary } from "@/features/engagement/reminders";

/** What a reminder notification says (the service worker asks after a payload-free push). */
export async function GET() {
  const user = await routeUser();
  const fallback = { title: "知拾", body: "花几分钟复习一下吧。", url: "/today" };
  if (!user) return Response.json(fallback, { headers: PRIVATE_HEADERS });
  const s = await withUser(user.id, (tx) => reminderSummary(tx, user.id));
  return Response.json(s ?? { title: "今日目标已完成", body: "做得好，明天继续。", url: "/today" }, { headers: PRIVATE_HEADERS });
}
