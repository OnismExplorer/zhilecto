import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { system, type Tx } from "@/lib/db";
import { recordLogin, type LoginMethod } from "./login-events";
import { safeNext } from "@/lib/safe-next";

export const SESSION_COOKIE = "zl_session";
/** Set by the proxy on page requests: the path asked for. */
export const PATH_HEADER = "x-zl-path";
const SESSION_DAYS = 30;
const TOUCH_INTERVAL_MS = 6 * 60 * 60 * 1000;
const apiSession = new AsyncLocalStorage<{ token: string; user: SessionUser }>();

export type SessionUser = {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  /** An administrator reset the password: a new one must be chosen before anything else. */
  mustChangePassword: boolean;
};

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function cookieSecure() {
  return process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false";
}

/**
 * Starts a session. `method` marks a sign-in (recorded for the account's login history); sessions
 * handed over between the mini program's two sides are not new sign-ins and pass none.
 */
export async function issueSession(userId: string, sql: Tx = system(), wechatAppId: string | null = null, method?: LoginMethod) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  await sql`
    INSERT INTO auth_sessions (user_id, token_hash, created_at, last_seen_at, expires_at, user_agent, wechat_app_id)
    VALUES (${userId}, ${hashToken(token)}, ${sql.now}, ${sql.now}, ${expires}, ${ua}, ${wechatAppId})`;
  if (method) await recordLogin(userId, method, true, sql);
  return { token, expires };
}

export async function createSession(userId: string, method?: LoginMethod) {
  const { token, expires } = await issueSession(userId, system(), null, method);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(),
    path: "/",
    expires,
  });
}

/** Resolves the signed-in user for this request, or null. Memoized per request. */
async function findSessionUser(token: string): Promise<SessionUser | null> {
  const sql = system();
  const rows = await sql<
    { sessionId: string; lastSeenAt: Date; id: string; email: string; displayName: string | null; avatarUrl: string | null; mustChangePassword: boolean }[]
  >`
    SELECT s.id AS session_id, s.last_seen_at, u.id, u.email, u.display_name, u.avatar_url, u.must_change_password
    FROM auth_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${hashToken(token)} AND s.expires_at > ${sql.now} AND u.disabled_at IS NULL`;
  const row = rows[0];
  if (!row) return null;
  if (Date.now() - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await sql`UPDATE auth_sessions SET last_seen_at = ${sql.now} WHERE id = ${row.sessionId}`;
  }
  return { id: row.id, email: row.email, displayName: row.displayName, avatarUrl: row.avatarUrl, mustChangePassword: Boolean(row.mustChangePassword) };
}

const getWebSessionUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? findSessionUser(token) : null;
});

export function getSessionUser() {
  return apiSession.getStore()?.user ?? getWebSessionUser();
}

export async function withApiSession(request: Request, run: () => Promise<Response>) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const user = token ? await findSessionUser(token) : null;
  if (!token || !user) {
    return Response.json(
      { ok: false, code: "UNAUTHENTICATED", message: "登录已过期，请重新登录。" },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return apiSession.run({ token, user }, run);
}

export async function currentSessionToken() {
  return apiSession.getStore()?.token ?? (await cookies()).get(SESSION_COOKIE)?.value;
}

/** The caller presented an explicit bearer credential, independent of browser cookies. */
export function hasApiSession() {
  return apiSession.getStore() !== undefined;
}

export async function revokeSession(token: string) {
  await system()`DELETE FROM auth_sessions WHERE token_hash = ${hashToken(token)}`;
}

/** For pages: redirects to /login when there is no valid session. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    // Only call it "expired" when the browser actually presented a (now invalid) session.
    const hadSession = (await cookies()).has(SESSION_COOKIE);
    const q = new URLSearchParams(hadSession ? { expired: "1" } : {});
    const back = (await headers()).get(PATH_HEADER);
    // Back to the page asked for (an invitation, a question from a notification) after signing in.
    if (back && back !== "/today" && safeNext(back, "") === back) q.set("next", back);
    redirect(`/login${q.size ? `?${q}` : ""}`);
  }
  return user;
}

/** For the app's pages: like requireUser, and sends an account whose password was reset to choose a new one. */
export async function requireActiveUser(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.mustChangePassword) redirect("/password");
  return user;
}

export function hashSessionToken(token: string) {
  return hashToken(token);
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await revokeSession(token);
  jar.delete(SESSION_COOKIE);
}
