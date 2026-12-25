import { NextResponse } from "next/server";
import { ActionFailure } from "@/lib/action-failure";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { publishChange } from "@/lib/realtime";
import { BodyLimitError, readFormLimited } from "@/lib/request-body";
import { SCAN_LIMITS } from "@/lib/scan";
import { scanInput, scanQuestions } from "@/features/ai/scan";

/** 拍照录题: multipart fields "image" (one or more), "topic" and "mode". Returns the draft it made. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const closed = await refuseWrite(user.id);
  if (closed) return closed;
  let form: FormData;
  try {
    form = await readFormLimited(request, SCAN_LIMITS.images * SCAN_LIMITS.imageBytes + 64 * 1024);
  } catch (error) {
    if (error instanceof BodyLimitError) return jsonError(413, "LIMIT", "图片太大，请分几次识别。");
    return jsonError(400, "VALIDATION", "上传内容无效。");
  }
  const files = form.getAll("image").filter((f): f is File => f instanceof File);
  if (files.some((f) => f.size > SCAN_LIMITS.imageBytes)) return jsonError(413, "LIMIT", "单张图片不能超过 4 MB。");
  const input = scanInput.safeParse({ topic: form.get("topic") ?? "", mode: form.get("mode") ?? "copy" });
  if (!input.success) return jsonError(400, "VALIDATION", "请检查专题。");
  try {
    const draft = await scanQuestions(user.id, await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer()))), input.data);
    await publishChange(user.id);
    return NextResponse.json({ ok: true, data: draft }, { headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof ActionFailure) return jsonError(err.code === "LIMIT" ? 429 : 400, err.code, err.message);
    throw err;
  }
}
