import "server-only";
import type { Tx } from "@/lib/db";

/**
 * In-app notifications: things that happened to an account while it was elsewhere (a contribution
 * reviewed, AI access decided, an achievement unlocked). Written by whoever caused them, in the
 * transaction of the change — an administrator's (schema owner) or the account's own — and read
 * only by their owner. Old read ones are pruned as new ones arrive.
 */
export type NotificationKind = "contribution" | "ai_access" | "achievement" | "account" | "group" | "challenge" | "exam" | "interview";

export type Notification = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  href: string | null;
  readAt: Date | null;
  createdAt: Date;
};

const KEEP = 200;

export async function notify(tx: Tx, ownerId: string, n: { kind: NotificationKind; title: string; body?: string; href?: string | null }) {
  await tx`
    INSERT INTO notifications (owner_id, kind, title, body, href, created_at)
    VALUES (${ownerId}, ${n.kind}, ${n.title.slice(0, 120)}, ${(n.body ?? "").slice(0, 500)}, ${n.href ?? null}, ${tx.now})`;
  // Keep the newest KEEP; the rest go once they have been read.
  const [edge] = await tx<{ createdAt: Date }[]>`
    SELECT created_at FROM notifications WHERE owner_id = ${ownerId} ORDER BY created_at DESC LIMIT 1 OFFSET ${KEEP}`;
  if (edge) await tx`DELETE FROM notifications WHERE owner_id = ${ownerId} AND read_at IS NOT NULL AND created_at <= ${edge.createdAt}`;
}

export async function unreadCount(tx: Tx) {
  const [row] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM notifications WHERE ${tx.owner()} AND read_at IS NULL`;
  return Number(row?.n ?? 0);
}

export async function listNotifications(tx: Tx, { unread = false, page = 1, size = 20 }: { unread?: boolean; page?: number; size?: number } = {}) {
  const where = unread ? tx`${tx.owner()} AND read_at IS NULL` : tx.owner();
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM notifications WHERE ${where}`;
  const rows = await tx<Notification[]>`
    SELECT id, kind, title, body, href, read_at, created_at FROM notifications WHERE ${where}
    ORDER BY created_at DESC, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return { rows, total: Number(n) };
}

/** Marks some (or, without ids, all) of the account's notifications read. */
export async function markRead(tx: Tx, ids?: string[]) {
  if (ids && !ids.length) return 0;
  const res = await tx`
    UPDATE notifications SET read_at = ${tx.now}
    WHERE ${tx.owner()} AND read_at IS NULL${ids ? tx` AND id IN ${tx.in(ids)}` : tx``}`;
  return res.count;
}

export async function deleteRead(tx: Tx) {
  const res = await tx`DELETE FROM notifications WHERE ${tx.owner()} AND read_at IS NOT NULL`;
  return res.count;
}

/** The newest unread notification of this kind from the last few minutes (what a push right after it says). */
export async function recentUnread(tx: Tx, kind: NotificationKind, withinMs = 10 * 60_000) {
  const [n] = await tx<{ title: string; body: string; href: string | null }[]>`
    SELECT title, body, href FROM notifications
    WHERE ${tx.owner()} AND kind = ${kind} AND read_at IS NULL AND created_at >= ${new Date(tx.now.getTime() - withinMs)}
    ORDER BY created_at DESC LIMIT 1`;
  return n ?? null;
}
