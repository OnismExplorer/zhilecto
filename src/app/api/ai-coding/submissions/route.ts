import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/db";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { readBodyLimited, BodyLimitError } from "@/lib/request-body";
import { createSubmission, listSubmissions, publicReport } from "@/features/ai-coding/service";
import { CodingFailure } from "@/features/ai-coding/schemas";
import { resolveCodingAccess } from "@/features/ai-coding/generation";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "请先登录");
  const closed = await refuseWrite(user.id);
  if (closed) return closed;
  try {
    const body = JSON.parse(Buffer.from(await readBodyLimited(request, 450000)).toString("utf8"));
    const access = body?.mode === "prompt" ? await resolveCodingAccess(user.id) : null;
    const row = await withUser(user.id, (tx) => createSubmission(tx, body, access?.profile ?? null, access?.caller));
    return NextResponse.json({ ok: true, data: publicReport(row) }, { status: 202, headers: PRIVATE_HEADERS });
  } catch (error) {
    if (error instanceof CodingFailure) return jsonError(error.status, "VALIDATION", error.message);
    if (error instanceof BodyLimitError) return jsonError(413, "VALIDATION", "提交内容过大");
    if (error instanceof z.ZodError || error instanceof SyntaxError) return jsonError(400, "VALIDATION", "请检查提交内容、次数和请求标识");
    throw error;
  }
}
export async function GET(request: Request) {
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "请先登录");
  const questionId = new URL(request.url).searchParams.get("questionId");
  if (!z.uuid().safeParse(questionId).success) return jsonError(400, "VALIDATION", "题目标识无效");
  const rows = await withUser(user.id, (tx) => listSubmissions(tx, questionId!));
  return NextResponse.json({ ok: true, data: rows.map(publicReport) }, { headers: PRIVATE_HEADERS });
}
