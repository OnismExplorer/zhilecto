import { appOrigin } from "@/lib/auth/github";
import { calendarFeed } from "@/features/calendar/service";

/** 日历订阅: read by calendar apps, which cannot sign in. The address is the proof (features/calendar/service). */
export async function GET(request: Request, { params }: RouteContext<"/api/calendar/[token]">) {
  const { token } = await params;
  const file = await calendarFeed(token, appOrigin(request));
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" };
  if (!file) return new Response("这个日历地址已经失效，请在「设置 → 日历订阅」里重新添加。\n", { status: 404, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(file, { headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="zhilecto.ics"' } });
}
