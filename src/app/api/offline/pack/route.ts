import { NextResponse } from "next/server";
import { ActionFailure } from "@/lib/action";
import { withUser } from "@/lib/db";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { issuePack, packRequest } from "@/features/offline/service";

/** Issues an offline pack (POST so it is never cached or prefetched). */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const closed = await refuseWrite(user.id);
  if (closed) return closed;
  const parsed = packRequest.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "VALIDATION", "题包参数无效。");
  try {
    const pack = await withUser(user.id, (tx) => issuePack(tx, user.id, parsed.data));
    return NextResponse.json({ ok: true, data: pack }, { headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof ActionFailure) return jsonError(400, err.code, err.message);
    throw err;
  }
}
