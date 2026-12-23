import { NextResponse } from "next/server";
import { withUser } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { publishChange } from "@/lib/realtime";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { LIMITS } from "@/lib/validation/limits";
import { saveAttachment } from "@/features/attachments/service";
import { attachmentUrl } from "@/features/attachments/media";
import { BodyLimitError, readFormLimited } from "@/lib/request-body";

/** Image upload for the Markdown editor (multipart field "file"). Returns the Markdown to insert. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const closed = await refuseWrite(user.id);
  if (closed) return closed;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > LIMITS.imageMaxBytes + 64 * 1024) return jsonError(413, "VALIDATION", "图片超过 5 MB。");
  let file: File | null = null;
  try {
    const form = await readFormLimited(request, LIMITS.imageMaxBytes + 64 * 1024);
    const f = form.get("file");
    file = f instanceof File ? f : null;
  } catch (error) {
    if (error instanceof BodyLimitError) return jsonError(413, "LIMIT", "图片超过 5 MB。");
    return jsonError(400, "VALIDATION", "上传内容无效。");
  }
  if (!file) return jsonError(400, "VALIDATION", "没有收到文件。");
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await withUser(user.id, (tx) => saveAttachment(tx, user.id, bytes, file.name || null, ["image"]));
    await publishChange(user.id);
    const alt = (file.name || "图片").replace(/\.[a-z0-9]+$/i, "").replace(/[[\]]/g, "");
    return NextResponse.json(
      { ok: true, id: saved.id, url: attachmentUrl(saved.id), markdown: `![${alt}](${attachmentUrl(saved.id)})` },
      { headers: PRIVATE_HEADERS },
    );
  } catch (err) {
    if (err instanceof ActionFailure) return jsonError(400, err.code, err.message);
    throw err;
  }
}
