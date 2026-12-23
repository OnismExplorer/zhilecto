import { NextResponse } from "next/server";
import { z } from "zod";
import { publishChange } from "@/lib/realtime";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { offlineRating, syncOfflineRatings } from "@/features/offline/service";

const body = z.object({ ratings: z.array(offlineRating).min(1).max(500) });

/** Uploads ratings made offline. Idempotent per request id; returns one result per rating. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录后同步。离线自评仍保留在这台设备上。");
  const closed = await refuseWrite(user.id);
  if (closed) return closed;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "VALIDATION", "同步内容无效。");
  const results = await syncOfflineRatings(user.id, parsed.data.ratings);
  if (results.some((r) => r.status === "applied")) await publishChange(user.id);
  return NextResponse.json({ ok: true, data: results }, { headers: PRIVATE_HEADERS });
}
