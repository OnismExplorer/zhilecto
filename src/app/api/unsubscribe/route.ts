import { jsonError } from "@/lib/http";
import { setWinback, validUnsubscribe } from "@/features/engagement/winback";

/** One-click unsubscribe (RFC 8058) for 唤回 emails: mail clients POST to the List-Unsubscribe URL. */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const userId = validUnsubscribe({ u: url.searchParams.get("u") ?? undefined, s: url.searchParams.get("s") ?? undefined });
  if (!userId) return jsonError(400, "VALIDATION", "链接无效。");
  await setWinback(userId, false);
  return Response.json({ ok: true });
}
