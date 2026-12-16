import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "@/lib/auth/password";
import { ActionFailure } from "@/lib/action-failure";
import { dbErrorKind, system, withSystem } from "@/lib/db";
import { checkInvite, INVITE_REFUSAL } from "@/features/admin/invites";
import { deploymentMode } from "@/features/system/service";
import { insertAccount } from "./signup";

/**
 * Links sent by email: a password reset (30 minutes) and the confirmation of an email sign-up
 * (24 hours). A link is 32 random bytes; only its hash is stored. Opening a link only shows a
 * page — the token is spent by the form on that page — so mail scanners that fetch links do not
 * use them up.
 */
export const RESET_TTL_MS = 30 * 60_000;
export const SIGNUP_TTL_MS = 24 * 3600_000;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const isMailToken = (v: unknown): v is string => typeof v === "string" && TOKEN.test(v);
export const newToken = () => randomBytes(32).toString("base64url");
/** The stored form of a link's token; the purpose keeps a token of one kind from matching another. */
export const hash = (purpose: "reset" | "signup" | "email", token: string) => createHash("sha256").update(`${purpose}:${token}`).digest("hex");
const normalize = (email: string) => email.trim().toLowerCase();

// ---- Password reset ---------------------------------------------------------------------------

/**
 * A reset link for the account with this email, or null when there is no such (enabled)
 * account. Replaces any earlier link for the account.
 */
export async function createPasswordReset(email: string): Promise<{ userId: string; email: string; token: string } | null> {
  const token = newToken();
  return withSystem(async (tx) => {
    const [user] = await tx<{ id: string; email: string }[]>`SELECT id, email FROM users WHERE lower(email) = ${normalize(email)} AND disabled_at IS NULL`;
    if (!user) return null;
    await tx`DELETE FROM password_resets WHERE user_id = ${user.id} OR expires_at < ${tx.now}`;
    await tx`
      INSERT INTO password_resets (token_hash, user_id, created_at, expires_at)
      VALUES (${hash("reset", token)}, ${user.id}, ${tx.now}, ${new Date(tx.now.getTime() + RESET_TTL_MS)})`;
    return { userId: user.id, email: user.email, token };
  });
}

/** The account a reset link is for, while it can still be used (the page; spends nothing). */
export async function peekPasswordReset(token: string): Promise<{ email: string } | null> {
  if (!isMailToken(token)) return null;
  const sql = system();
  const [row] = await sql<{ email: string }[]>`
    SELECT u.email FROM password_resets r JOIN users u ON u.id = r.user_id
    WHERE r.token_hash = ${hash("reset", token)} AND r.expires_at > ${sql.now} AND u.disabled_at IS NULL`;
  return row ?? null;
}

/**
 * Sets the new password and spends the link; every session of the account is signed out. The
 * account's id, or null when the link is unknown, used, expired or its account disabled.
 */
export async function redeemPasswordReset(token: string, password: string): Promise<string | null> {
  if (!isMailToken(token)) return null;
  const passwordHash = await hashPassword(password);
  return withSystem(async (tx) => {
    const key = hash("reset", token);
    const [row] = await tx<{ userId: string; expiresAt: Date }[]>`
      SELECT r.user_id, r.expires_at FROM password_resets r JOIN users u ON u.id = r.user_id
      WHERE r.token_hash = ${key} AND u.disabled_at IS NULL${tx.forUpdate("r")}`;
    const spent = await tx`DELETE FROM password_resets WHERE token_hash = ${key}`;
    if (!row || spent.count !== 1 || new Date(row.expiresAt).getTime() <= tx.now.getTime()) return null;
    await tx`UPDATE users SET password_hash = ${passwordHash}, must_change_password = ${false} WHERE id = ${row.userId}`;
    await tx`DELETE FROM password_resets WHERE user_id = ${row.userId}`;
    await tx`DELETE FROM auth_sessions WHERE user_id = ${row.userId}`;
    return row.userId;
  });
}

// ---- Sign-up confirmation ---------------------------------------------------------------------

export type PendingInput = { email: string; password: string; name: string; invite: string | null; next: string | null };

/**
 * Keeps a sign-up until its address is confirmed. Null when the email already has an account;
 * fails when the invite cannot be used or sign-up is closed. `id` asks for the message again.
 */
export async function createPendingSignup(input: PendingInput): Promise<{ id: string; email: string; token: string } | null> {
  const email = normalize(input.email);
  if (input.invite) {
    const status = await checkInvite(input.invite);
    if (status !== "active") throw new ActionFailure("FORBIDDEN", INVITE_REFUSAL[status ?? "missing"]);
  } else if ((await deploymentMode()) !== "public") {
    throw new ActionFailure("FORBIDDEN", "此站点为私人部署，不开放注册。");
  }
  const passwordHash = await hashPassword(input.password);
  const id = randomBytes(18).toString("base64url");
  const token = newToken();
  return withSystem(async (tx) => {
    const [taken] = await tx`SELECT 1 FROM users WHERE lower(email) = ${email}`;
    if (taken) return null;
    await tx`DELETE FROM pending_signups WHERE expires_at < ${tx.now}`;
    await tx`
      INSERT INTO pending_signups (id, token_hash, email, password_hash, display_name, invite_token, next_path, created_at, expires_at)
      VALUES (${id}, ${hash("signup", token)}, ${email}, ${passwordHash}, ${input.name.trim() || null}, ${input.invite}, ${input.next},
        ${tx.now}, ${new Date(tx.now.getTime() + SIGNUP_TTL_MS)})`;
    return { id, email, token };
  });
}

/** A new link for a waiting sign-up (the earlier one stops working); null when it is gone. */
export async function renewPendingSignup(id: string): Promise<{ email: string; token: string } | null> {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) return null;
  const token = newToken();
  return withSystem(async (tx) => {
    const [row] = await tx<{ email: string }[]>`SELECT email FROM pending_signups WHERE id = ${id} AND expires_at > ${tx.now}`;
    if (!row) return null;
    await tx`UPDATE pending_signups SET token_hash = ${hash("signup", token)}, expires_at = ${new Date(tx.now.getTime() + SIGNUP_TTL_MS)} WHERE id = ${id}`;
    return { email: row.email, token };
  });
}

/** The waiting sign-up a link confirms (the page; spends nothing). */
export async function peekPendingSignup(token: string): Promise<{ email: string; name: string | null } | null> {
  if (!isMailToken(token)) return null;
  const sql = system();
  const [row] = await sql<{ email: string; displayName: string | null }[]>`
    SELECT email, display_name FROM pending_signups WHERE token_hash = ${hash("signup", token)} AND expires_at > ${sql.now}`;
  return row ? { email: row.email, name: row.displayName } : null;
}

/** Whether a sign-up for this address is waiting for its confirmation (the sign-in form's hint). */
export async function hasPendingSignup(email: string) {
  const sql = system();
  const [row] = await sql`SELECT 1 FROM pending_signups WHERE email = ${normalize(email)} AND expires_at > ${sql.now}`;
  return Boolean(row);
}

export type Confirmed = { ok: true; userId: string; invited: boolean; next: string | null } | { ok: false; reason: "invalid" | "taken" };

/**
 * Creates the account a confirmation link was sent for, with the password chosen at sign-up.
 * Every other sign-up waiting for the same address is dropped. Fails (saying why) when the
 * invite can no longer be used or sign-up has closed meanwhile.
 */
export async function confirmPendingSignup(token: string): Promise<Confirmed> {
  if (!isMailToken(token)) return { ok: false, reason: "invalid" };
  const open = (await deploymentMode()) === "public";
  try {
    return await withSystem(async (tx): Promise<Confirmed> => {
      const key = hash("signup", token);
      const [row] = await tx<{ email: string; passwordHash: string; displayName: string | null; inviteToken: string | null; nextPath: string | null; expiresAt: Date }[]>`
        SELECT email, password_hash, display_name, invite_token, next_path, expires_at FROM pending_signups WHERE token_hash = ${key}${tx.forUpdate()}`;
      if (!row || new Date(row.expiresAt).getTime() <= tx.now.getTime()) return { ok: false, reason: "invalid" };
      if (!row.inviteToken && !open) throw new ActionFailure("FORBIDDEN", "此站点已改为私人部署，不再开放注册。");
      const userId = await insertAccount(tx, { email: row.email, passwordHash: row.passwordHash, name: row.displayName, invite: row.inviteToken });
      await tx`DELETE FROM pending_signups WHERE email = ${row.email}`;
      return userId ? { ok: true, userId, invited: Boolean(row.inviteToken), next: row.nextPath } : { ok: false, reason: "taken" };
    });
  } catch (err) {
    // Two links for one address confirmed at the same moment: the second finds it taken.
    if (dbErrorKind(err) === "unique") return { ok: false, reason: "taken" };
    throw err;
  }
}
