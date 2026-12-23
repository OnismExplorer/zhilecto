import { NextResponse } from "next/server";
import { z } from "zod";
import { ActionFailure } from "@/lib/action";
import { withUser } from "@/lib/db";
import { publishChange } from "@/lib/realtime";
import { jsonError, PRIVATE_HEADERS, refuseWrite, routeUser, sameOrigin } from "@/lib/http";
import { LIMITS } from "@/lib/validation/limits";
import { tagList, topicName } from "@/lib/validation/schemas";
import { normalizePath, type BatchFile } from "@/features/import-export/markdown-batch";
import { unpackArchive } from "@/lib/archive-worker";
import { commitKnowledgeBatch, previewKnowledgeBatch } from "@/features/import-export/import-service";
import { BodyLimitError, readFormLimited } from "@/lib/request-body";

function jsonField(v: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(v ?? "[]"));
  } catch {
    return null;
  }
}

/**
 * Batch knowledge import (multipart): several `.md` files, or one `.zip` with Markdown and images.
 *   POST ?mode=preview → per-file report (titles, duplicates, images found/missing), writes nothing
 *   POST ?mode=commit  → fields requestId, skip (JSON array of paths), topic, tags (JSON array)
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const closed = new URL(request.url).searchParams.get("mode") === "preview" ? null : await refuseWrite(user.id);
  if (closed) return closed;
  if (Number(request.headers.get("content-length") ?? 0) > LIMITS.zipImportMaxBytes + 1024 * 1024) {
    return jsonError(413, "LIMIT", "上传内容超过 50 MB，请拆分后导入。");
  }
  let form: FormData;
  try {
    form = await readFormLimited(request, LIMITS.zipImportMaxBytes + 1024 * 1024);
  } catch (error) {
    if (error instanceof BodyLimitError) return jsonError(413, "LIMIT", "上传内容超过 50 MB，请拆分后导入。");
    return jsonError(400, "VALIDATION", "上传内容无效。");
  }
  const uploads = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!uploads.length) return jsonError(400, "VALIDATION", "没有收到文件。");

  let files: BatchFile[] = [];
  let fatal: string | undefined;
  const zip = uploads.find((f) => /\.zip$/i.test(f.name));
  if (zip) {
    if (uploads.length > 1) return jsonError(400, "VALIDATION", "压缩包请单独上传。");
    if (zip.size > LIMITS.zipImportMaxBytes) return jsonError(413, "LIMIT", "压缩包超过 50 MB。");
    try {
      const entries = await unpackArchive(new Uint8Array(await zip.arrayBuffer()), {
        maxBytes: 200 * 1024 * 1024,
        maxEntries: 2000,
        maxEntryBytes: LIMITS.imageMaxBytes,
        pattern: "^(?!.*(?:^|/)(?:__MACOSX|\\.DS_Store)).*\\.(md|markdown|png|jpe?g|gif|webp|avif)$",
      });
      files = Object.entries(entries).flatMap(([name, bytes]) => {
        const path = normalizePath(name);
        return path ? [{ path, bytes }] : [];
      });
    } catch {
      fatal = "压缩包无效，或解压后超过大小、文件数量限制。";
    }
  } else {
    if (uploads.length > LIMITS.markdownBatchMaxFiles) return jsonError(400, "VALIDATION", `一次最多 ${LIMITS.markdownBatchMaxFiles} 个文件。`);
    files = await Promise.all(uploads.map(async (f) => ({ path: f.name.replace(/[\\/]/g, "_"), bytes: new Uint8Array(await f.arrayBuffer()) })));
  }
  const fileName = (zip?.name ?? (uploads.length === 1 ? uploads[0].name : `${uploads.length} 个文件`)).slice(0, 255);

  const mode = new URL(request.url).searchParams.get("mode");
  if (mode === "preview") {
    const preview = await withUser(user.id, (tx) => previewKnowledgeBatch(tx, files, fatal));
    return NextResponse.json({ ok: true, data: preview }, { headers: PRIVATE_HEADERS });
  }
  if (mode !== "commit") return jsonError(400, "VALIDATION", "未知的操作。");
  if (fatal) return jsonError(422, "VALIDATION", fatal);
  const fields = z
    .object({
      requestId: z.uuid(),
      skip: z.array(z.string().max(1000)).max(LIMITS.markdownBatchMaxFiles),
      topic: topicName.default(""),
      tags: tagList.default([]),
    })
    .safeParse({
      requestId: form.get("requestId"),
      skip: jsonField(form.get("skip")),
      topic: form.get("topic") ?? "",
      tags: jsonField(form.get("tags")),
    });
  if (!fields.success) return jsonError(400, "VALIDATION", fields.error.issues[0]?.message ?? "参数无效。");
  try {
    const res = await withUser(user.id, (tx) => commitKnowledgeBatch(tx, user.id, { ...fields.data, files, fileName }));
    await publishChange(user.id);
    return NextResponse.json({ ok: true, data: res }, { headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof ActionFailure) return jsonError(err.code === "CONFLICT" ? 409 : 422, err.code, err.message);
    console.error("[import] knowledge batch failed", err);
    return jsonError(500, "ERROR", "导入失败，没有写入任何数据。可以直接重试，不会重复导入。");
  }
}
