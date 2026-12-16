import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { system, withSystem, type Tx } from "@/lib/db";

/**
 * One-time tickets that carry a signed-in user between the mini program's native pages and its
 * web-view. The two keep separate sessions (a bearer token in the mini program's storage, a
 * cookie in the web-view), so a ticket is how one side signs the other in without asking for the
 * password again:
 *   web → native: the website asks for a "native" ticket and opens a native page with it;
 *   native → web: a native page asks for a "web" ticket and loads /api/miniprogram/web-session.
 * A ticket lives for a minute, is stored only as a hash and is deleted when redeemed.
 */
export const HANDOFF_TTL_MS = 60_000;
export type HandoffPurpose = "native" | "web";

const TICKET = /^[A-Za-z0-9_-]{43}$/;
const hash = (ticket: string) => createHash("sha256").update("handoff:" + ticket).digest("hex");

export const isTicket = (value: unknown): value is string => typeof value === "string" && TICKET.test(value);

export async function createHandoff(userId: string, purpose: HandoffPurpose, sql: Tx = system()) {
  const ticket = randomBytes(32).toString("base64url");
  await sql`
    INSERT INTO auth_handoffs (token_hash, user_id, purpose, created_at, expires_at)
    VALUES (${hash(ticket)}, ${userId}, ${purpose}, ${sql.now}, ${new Date(sql.now.getTime() + HANDOFF_TTL_MS)})`;
  // Housekeeping: unredeemed tickets are worthless after a minute.
  if (Math.random() < 0.05) await sql`DELETE FROM auth_handoffs WHERE expires_at < ${sql.now}`;
  return ticket;
}

/**
 * The user a ticket was issued to, or null when it is unknown, expired, already redeemed, issued
 * for the other side, or its user has been disabled. A ticket is spent by this call either way.
 */
export async function redeemHandoff(ticket: string, purpose: HandoffPurpose): Promise<string | null> {
  if (!isTicket(ticket)) return null;
  return withSystem(async (tx) => {
    const key = hash(ticket);
    const [row] = await tx<{ userId: string; purpose: string; expiresAt: Date }[]>`
      SELECT h.user_id, h.purpose, h.expires_at FROM auth_handoffs h JOIN users u ON u.id = h.user_id
      WHERE h.token_hash = ${key} AND u.disabled_at IS NULL${tx.forUpdate("h")}`;
    const spent = await tx`DELETE FROM auth_handoffs WHERE token_hash = ${key}`;
    if (!row || spent.count !== 1 || row.purpose !== purpose) return null;
    return new Date(row.expiresAt).getTime() > tx.now.getTime() ? row.userId : null;
  });
}
