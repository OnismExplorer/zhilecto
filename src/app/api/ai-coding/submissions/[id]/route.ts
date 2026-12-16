import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/db";
import { jsonError, PRIVATE_HEADERS, routeUser, sameOrigin } from "@/lib/http";
import { cancelSubmission, getSubmission, publicReport } from "@/features/ai-coding/service";

async function handle(request: Request, context: { params: Promise<{ id: string }> }, cancel: boolean) {
  if (cancel && !sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "请先登录");
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return jsonError(400, "VALIDATION", "评测标识无效");
  const row = await withUser(user.id, (tx) => cancel ? cancelSubmission(tx, id) : getSubmission(tx, id));
  return row ? NextResponse.json({ ok: true, data: publicReport(row) }, { headers: PRIVATE_HEADERS }) : jsonError(404, "NOT_FOUND", "评测不存在");
}
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) { return handle(request, context, false); }
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) { return handle(request, context, true); }
