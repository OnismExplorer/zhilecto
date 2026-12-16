import "server-only";
import { system, type Tx } from "@/lib/db";

/** A signed-in device: one session (browser cookie, or a bearer token of the mini program's native side). */
export type DeviceSession = {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  userAgent: string | null;
  wechatAppId: string | null;
  current: boolean;
};

export async function listSessions(userId: string, currentTokenHash: string | null = null, sql: Tx = system()): Promise<DeviceSession[]> {
  const rows = await sql<(Omit<DeviceSession, "current"> & { tokenHash: string })[]>`
    SELECT id, token_hash, created_at, last_seen_at, expires_at, user_agent, wechat_app_id FROM auth_sessions
    WHERE user_id = ${userId} AND expires_at > ${sql.now} ORDER BY last_seen_at DESC, created_at DESC`;
  return rows.map(({ tokenHash, ...r }) => ({ ...r, current: tokenHash === currentTokenHash }));
}

/** Signs one device out (only one of this account's own). */
export async function revokeSessionById(userId: string, sessionId: string, sql: Tx = system()) {
  const res = await sql`DELETE FROM auth_sessions WHERE id = ${sessionId} AND user_id = ${userId}`;
  return res.count;
}

/** Signs every other device out; `keepTokenHash` is the session making the request. */
export async function revokeOtherSessions(userId: string, keepTokenHash: string, sql: Tx = system()) {
  const res = await sql`DELETE FROM auth_sessions WHERE user_id = ${userId} AND token_hash <> ${keepTokenHash}`;
  return res.count;
}
