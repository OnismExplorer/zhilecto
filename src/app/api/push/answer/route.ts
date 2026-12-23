import { z } from "zod";
import { withUser } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { answerFromNotification } from "@/features/engagement/reminders";

const body = z.object({
  questionId: z.uuid(),
  rating: z.enum(["again", "hard", "good"]),
  stateVersion: z.number().int().min(0),
  requestId: z.uuid(),
});

/** 今天这一题: the rating chosen from a reminder's buttons (sent by the service worker). */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "请先登录。");
  const closed = await refuseWrite(user.id);
  if (closed) return closed;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "VALIDATION", "参数无效。");
  try {
    const res = await withUser(user.id, (tx) => answerFromNotification(tx, user.id, parsed.data));
    if (!res) return jsonError(404, "NOT_FOUND", "这道题已被删除或归档。");
    return Response.json({ ok: true, nextDueAt: res.nextDueAt }, { headers: PRIVATE_HEADERS });
  } catch (e) {
    if (e instanceof ActionFailure && e.code === "CONFLICT") return jsonError(409, "CONFLICT", e.message);
    throw e;
  }
}
