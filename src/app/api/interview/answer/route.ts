import { NextResponse } from "next/server";
import { z } from "zod";
import { ActionFailure } from "@/lib/action";
import { withUser } from "@/lib/db";
import { publishChange } from "@/lib/realtime";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { LIMITS } from "@/lib/validation/limits";
import { saveAnswer } from "@/features/interview/service";
import { BodyLimitError, readFormLimited } from "@/lib/request-body";

const fields = z.object({
  sessionId: z.uuid(),
  answerId: z.uuid(),
  transcript: z.string().max(20000).default(""),
  durationMs: z.coerce.number().int().min(0).max(3 * 3600_000).nullable().default(null),
});

/** Saves one interview answer (multipart: fields + optional "audio" recording). */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。录音仍在这个页面中，重新登录前不要关闭。");
  const closed = await refuseWrite(user.id);
  if (closed) return closed;
  if (Number(request.headers.get("content-length") ?? 0) > LIMITS.audioMaxBytes + 1024 * 1024) return jsonError(413, "LIMIT", "录音超过 25 MB。");
  let form: FormData;
  try {
    form = await readFormLimited(request, LIMITS.audioMaxBytes + 1024 * 1024);
  } catch (error) {
    if (error instanceof BodyLimitError) return jsonError(413, "LIMIT", "录音超过 25 MB。");
    return jsonError(400, "VALIDATION", "上传内容无效。");
  }
  const parsed = fields.safeParse({
    sessionId: form.get("sessionId"),
    answerId: form.get("answerId"),
    transcript: form.get("transcript") ?? "",
    durationMs: form.get("durationMs") || null,
  });
  if (!parsed.success) return jsonError(400, "VALIDATION", "参数无效。");
  const audio = form.get("audio");
  const bytes = audio instanceof File && audio.size ? new Uint8Array(await audio.arrayBuffer()) : null;
  try {
    await withUser(user.id, (tx) => saveAnswer(tx, user.id, { ...parsed.data, audio: bytes }));
    await publishChange(user.id);
    return NextResponse.json({ ok: true }, { headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof ActionFailure) return jsonError(err.code === "CONFLICT" ? 409 : 400, err.code, err.message);
    throw err;
  }
}
