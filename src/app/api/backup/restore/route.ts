import { NextResponse } from "next/server";
import { z } from "zod";
import { ActionFailure } from "@/lib/action";
import { withUser } from "@/lib/db";
import { publishChange } from "@/lib/realtime";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { LIMITS } from "@/lib/validation/limits";
import { duplicateDecision } from "@/features/import-export/csv";
import { commitRestore, previewRestore, readBackupFile } from "@/features/import-export/backup-service";
import { BodyLimitError } from "@/lib/request-body";
import { readBodyFileLimited } from "@/lib/request-file";
import { claimArchiveJob } from "@/lib/archive-job";

/**
 * Dedicated upload path for backups (raw body: a v2 ZIP or a JSON file, up to 600 MB).
 *   POST ?mode=preview                                   → validation report and counts, writes nothing
 *   POST ?mode=commit&restore=empty|merge&duplicates=…   + X-Request-Id → transactional restore
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const closed = new URL(request.url).searchParams.get("mode") === "preview" ? null : await refuseWrite(user.id);
  if (closed) return closed;
  let release: (() => void) | undefined;
  let uploaded: Awaited<ReturnType<typeof readBodyFileLimited>> | undefined;
  try {
    release = claimArchiveJob();
    uploaded = await readBodyFileLimited(request, LIMITS.backupArchiveMaxBytes);
    const upload = await readBackupFile(uploaded.file, uploaded.digest);
    if ("error" in upload) return jsonError(422, "VALIDATION", upload.error);

    const params = new URL(request.url).searchParams;
    const mode = params.get("mode");
    if (mode === "preview") {
      const preview = await withUser(user.id, (tx) => previewRestore(tx, upload));
      return NextResponse.json({ ok: true, data: preview }, { headers: PRIVATE_HEADERS });
    }
    if (mode !== "commit") return jsonError(400, "VALIDATION", "未知的操作。");
    const requestId = z.uuid().safeParse(request.headers.get("x-request-id"));
    if (!requestId.success) return jsonError(400, "VALIDATION", "缺少请求标识。");
    const restore = params.get("restore") === "merge" ? "merge" : "empty";
    const duplicates = duplicateDecision.catch("skip").parse(params.get("duplicates") ?? "skip");
    const res = await withUser(user.id, (tx) => commitRestore(tx, user.id, upload, requestId.data, { mode: restore, duplicates }));
    await publishChange(user.id);
    return NextResponse.json({ ok: true, data: res }, { headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof BodyLimitError) return jsonError(413, "LIMIT", "备份文件超过 600 MB。");
    if (err instanceof ActionFailure) {
      return jsonError(err.code === "CONFLICT" ? 409 : 422, err.code, err.message, err.extra);
    }
    console.error("[restore] failed", err);
    return jsonError(500, "ERROR", "恢复失败，没有写入任何数据。请稍后重试。");
  } finally {
    try { await uploaded?.cleanup(); } finally { release?.(); }
  }
}
