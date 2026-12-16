import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/lib/db";
import { lockAccount } from "@/lib/db/account-lock";
import { ActionFailure } from "@/lib/action";
import { LIMITS } from "@/lib/validation/limits";
import { ATTACHMENT_URL_RE, sniffMedia, type MediaKind } from "./media";

export function attachmentQuota() {
  const mb = Number(process.env.ATTACHMENT_QUOTA_MB);
  return Number.isFinite(mb) && mb > 0 ? mb * 1024 * 1024 : LIMITS.attachmentQuotaBytes;
}

export type AttachmentMeta = {
  id: string;
  kind: MediaKind;
  mime: string;
  byteSize: number;
  fileName: string | null;
  createdAt: Date;
};

export async function storageUsed(tx: Tx): Promise<number> {
  const [row] = await tx<{ n: number | null }[]>`SELECT sum(byte_size) AS n FROM attachments WHERE ${tx.owner()}`;
  return Number(row?.n ?? 0);
}

/**
 * Stores an upload after sniffing its real type and checking size and quota. Identical bytes are
 * stored once per account (the existing attachment is returned).
 */
export async function saveAttachment(
  tx: Tx,
  ownerId: string,
  bytes: Uint8Array,
  fileName: string | null,
  allowed: MediaKind[] = ["image"],
): Promise<AttachmentMeta & { deduplicated: boolean }> {
  const type = sniffMedia(bytes);
  if (!type || !allowed.includes(type.kind)) {
    throw new ActionFailure(
      "VALIDATION",
      allowed.includes("audio") && !allowed.includes("image") ? "不支持的音频格式。" : "只支持 PNG、JPEG、GIF、WebP 或 AVIF 图片。",
    );
  }
  const max = type.kind === "image" ? LIMITS.imageMaxBytes : LIMITS.audioMaxBytes;
  if (bytes.byteLength > max) throw new ActionFailure("VALIDATION", `文件超过 ${Math.round(max / 1024 / 1024)} MB。`);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  // 同账号不同文件的并发上传也必须共享这把锁，保护总额度与去重检查。
  await lockAccount(tx);
  const [existing] = await tx<AttachmentMeta[]>`
    SELECT id, kind, mime, byte_size, file_name, created_at FROM attachments WHERE ${tx.owner()} AND sha256 = ${sha256}`;
  if (existing) return { ...existing, deduplicated: true };
  if ((await storageUsed(tx)) + bytes.byteLength > attachmentQuota()) {
    throw new ActionFailure("VALIDATION", "附件空间已满，请先在「附件管理」中删除不再使用的文件。");
  }
  const name = fileName ? fileName.replace(/[\u0000-\u001f]/g, "").slice(0, 255) : null;
  const [row] = await tx<AttachmentMeta[]>`
    INSERT INTO attachments (owner_id, kind, mime, byte_size, sha256, file_name, data, created_at)
    VALUES (${ownerId}, ${type.kind}, ${type.mime}, ${bytes.byteLength}, ${sha256}, ${name}, ${Buffer.from(bytes)}, ${tx.now})
    RETURNING id, kind, mime, byte_size, file_name, created_at`;
  return { ...row, deduplicated: false };
}

export async function readAttachment(tx: Tx, id: string) {
  const [row] = await tx<{ mime: string; data: Buffer; byteSize: number; fileName: string | null }[]>`
    SELECT mime, data, byte_size, file_name FROM attachments WHERE ${tx.owner()} AND id = ${id}`;
  return row ?? null;
}

export type AttachmentUsage = { kind: "question" | "knowledge" | "interview"; id: string; title: string };

/** Where each attachment is referenced (Markdown links and interview recordings). */
export async function attachmentUsage(tx: Tx): Promise<Map<string, AttachmentUsage[]>> {
  const usage = new Map<string, AttachmentUsage[]>();
  const add = (attId: string, u: AttachmentUsage) => usage.set(attId, [...(usage.get(attId) ?? []), u]);
  const marker = "%/api/attachments/%";
  const questions = await tx<{ id: string; prompt: string; text: string }[]>`
    SELECT id, substr(prompt, 1, 80) AS prompt, prompt || ' ' || key_points_md || ' ' || answer_md || ' ' || personal_answer_md || ' ' || pitfalls_md AS text
    FROM questions WHERE ${tx.owner()} AND (prompt || key_points_md || answer_md || personal_answer_md || pitfalls_md) LIKE ${marker}`;
  for (const q of questions) for (const m of q.text.matchAll(ATTACHMENT_URL_RE)) add(m[1], { kind: "question", id: q.id, title: q.prompt });
  const knowledge = await tx<{ id: string; title: string; text: string }[]>`
    SELECT id, title, summary || ' ' || body_md AS text FROM knowledge_items
    WHERE ${tx.owner()} AND (summary || body_md) LIKE ${marker}`;
  for (const k of knowledge) for (const m of k.text.matchAll(ATTACHMENT_URL_RE)) add(m[1], { kind: "knowledge", id: k.id, title: k.title });
  const audio = await tx<{ attachmentId: string; sessionId: string; title: string }[]>`
    SELECT a.audio_attachment_id AS attachment_id, s.id AS session_id, s.title
    FROM interview_answers a JOIN interview_sessions s ON s.id = a.session_id
    WHERE ${tx.owner("a")} AND a.audio_attachment_id IS NOT NULL`;
  for (const a of audio) add(a.attachmentId, { kind: "interview", id: a.sessionId, title: a.title });
  for (const [k, list] of usage) usage.set(k, list.filter((u, i) => list.findIndex((x) => x.kind === u.kind && x.id === u.id) === i));
  return usage;
}

export async function listAttachments(tx: Tx) {
  const [rows, usage, used] = await Promise.all([
    tx<AttachmentMeta[]>`
      SELECT id, kind, mime, byte_size, file_name, created_at FROM attachments WHERE ${tx.owner()} ORDER BY created_at DESC LIMIT 500`,
    attachmentUsage(tx),
    storageUsed(tx),
  ]);
  return { items: rows.map((r) => ({ ...r, usage: usage.get(r.id) ?? [] })), used, quota: attachmentQuota() };
}

/** Deletes attachments. Referenced ones are only deleted with `force` (their images then break). */
export async function deleteAttachments(tx: Tx, ids: string[], force = false): Promise<number> {
  if (!ids.length) return 0;
  if (!force) {
    const usage = await attachmentUsage(tx);
    if (ids.some((id) => usage.has(id))) throw new ActionFailure("CONFLICT", "有附件仍被题目、知识点或面试录音引用。");
  }
  const res = await tx`DELETE FROM attachments WHERE ${tx.owner()} AND id IN ${tx.in(ids)}`;
  return res.count;
}
