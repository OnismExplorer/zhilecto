import "server-only";
import { headers } from "next/headers";
import { system, type Tx } from "@/lib/db";

export type { LoginMethod } from "./device";
import type { LoginMethod } from "./device";

/** Sign-ins are kept for half a year. */
const KEEP_DAYS = 180;

async function requestMeta() {
  try {
    const h = await headers();
    return {
      ip: (h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null)?.slice(0, 64) ?? null,
      userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    };
  } catch {
    // Outside a request (scripts, tests).
    return { ip: null, userAgent: null };
  }
}

/** Records a sign-in (or a wrong password for an existing account) and drops this account's old ones. */
export async function recordLogin(userId: string, method: LoginMethod, success: boolean, sql: Tx = system()) {
  const { ip, userAgent } = await requestMeta();
  await sql`INSERT INTO login_events (user_id, method, success, ip, user_agent, created_at) VALUES (${userId}, ${method}, ${success}, ${ip}, ${userAgent}, ${sql.now})`;
  await sql`DELETE FROM login_events WHERE user_id = ${userId} AND created_at < ${new Date(sql.now.getTime() - KEEP_DAYS * 86400_000)}`;
}

export type LoginEvent = { id: string; method: LoginMethod; success: boolean; ip: string | null; userAgent: string | null; createdAt: Date };

export async function recentLogins(userId: string, limit = 20, sql: Tx = system()): Promise<LoginEvent[]> {
  return sql<LoginEvent[]>`
    SELECT id, method, success, ip, user_agent, created_at FROM login_events
    WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT ${limit}`;
}
