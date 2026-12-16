import "server-only";
import { ActionFailure } from "@/lib/action-failure";
import { system, withSystem } from "@/lib/db";
import { sniffMedia } from "@/features/attachments/media";

/**
 * Profile pictures. The browser crops and scales the picture to a small square before uploading;
 * here only the bytes decide what it is (PNG, JPEG or WebP, never SVG) and how big it may be.
 * The picture is served to signed-in visitors at a versioned address, so it can be cached for good.
 */
export const AVATAR_MAX_BYTES = 512 * 1024;
const ALLOWED = new Set(["image/webp", "image/jpeg", "image/png"]);

export const avatarUrl = (userId: string, version: string) => `/api/avatars/${userId}?v=${version}`;

export async function saveAvatar(userId: string, bytes: Uint8Array) {
  if (!bytes.byteLength) throw new ActionFailure("VALIDATION", "请选择一张图片。");
  if (bytes.byteLength > AVATAR_MAX_BYTES) throw new ActionFailure("LIMIT", "图片太大了，请换一张或缩小后再试。");
  const mime = sniffMedia(bytes)?.mime;
  if (!mime || !ALLOWED.has(mime)) throw new ActionFailure("VALIDATION", "仅支持 PNG、JPEG 或 WebP 图片。");
  return withSystem(async (tx) => {
    const data = Buffer.from(bytes);
    const updated = await tx`UPDATE user_avatars SET mime = ${mime}, data = ${data}, byte_size = ${bytes.byteLength}, updated_at = ${tx.now} WHERE user_id = ${userId}`;
    if (!updated.count) {
      await tx`INSERT INTO user_avatars (user_id, mime, data, byte_size, updated_at) VALUES (${userId}, ${mime}, ${data}, ${bytes.byteLength}, ${tx.now})`;
    }
    const url = avatarUrl(userId, tx.now.getTime().toString(36));
    await tx`UPDATE users SET avatar_url = ${url} WHERE id = ${userId}`;
    return url;
  });
}

/** Removes the uploaded picture; the account shows its initial again. */
export async function removeAvatar(userId: string) {
  await withSystem(async (tx) => {
    await tx`DELETE FROM user_avatars WHERE user_id = ${userId}`;
    await tx`UPDATE users SET avatar_url = NULL WHERE id = ${userId}`;
  });
}

export async function readAvatar(userId: string) {
  const [row] = await system()<{ mime: string; data: Uint8Array }[]>`SELECT mime, data FROM user_avatars WHERE user_id = ${userId}`;
  return row ? { mime: row.mime, data: Buffer.from(row.data) } : null;
}
