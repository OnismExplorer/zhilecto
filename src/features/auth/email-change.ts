import "server-only";
import { ActionFailure } from "@/lib/action-failure";
import { dbErrorKind, system, withSystem } from "@/lib/db";
import { hash, isMailToken, newToken } from "./recovery";

/**
 * Changing the account's email address — or adding a real one to a GitHub account that only has
 * the placeholder GitHub gives private addresses. The new address takes effect only once a link
 * sent to it is used (24 hours), so nobody can put an address they do not read on an account.
 * One change waits per account; asking again replaces it. Only the link's hash is stored.
 */
export const EMAIL_CHANGE_TTL_MS = 24 * 3600_000;

/** The address a GitHub account gets when its email is private: no message reaches it. */
export const isPlaceholderEmail = (email: string) => /@users\.noreply\.github\.com$/i.test(email);

const normalize = (email: string) => email.trim().toLowerCase();

/** Starts a change to `newEmail`. Fails when it is the current address or another account's. */
export async function requestEmailChange(userId: string, newEmail: string): Promise<{ email: string; token: string }> {
  const email = normalize(newEmail);
  const token = newToken();
  return withSystem(async (tx) => {
    const [user] = await tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${userId} AND disabled_at IS NULL`;
    if (!user) throw new ActionFailure("NOT_FOUND", "账号不存在。");
    if (normalize(user.email) === email) throw new ActionFailure("VALIDATION", "这已经是你账号的邮箱。", { fieldErrors: { email: "这已经是你账号的邮箱" } });
    const [taken] = await tx`SELECT 1 FROM users WHERE lower(email) = ${email}`;
    if (taken) throw new ActionFailure("CONFLICT", "这个邮箱已被另一个账号使用。", { fieldErrors: { email: "这个邮箱已被另一个账号使用" } });
    await tx`DELETE FROM email_changes WHERE user_id = ${userId} OR expires_at < ${tx.now}`;
    await tx`
      INSERT INTO email_changes (token_hash, user_id, new_email, created_at, expires_at)
      VALUES (${hash("email", token)}, ${userId}, ${email}, ${tx.now}, ${new Date(tx.now.getTime() + EMAIL_CHANGE_TTL_MS)})`;
    return { email, token };
  });
}

/** The change waiting for confirmation, if any (the settings page). */
export async function pendingEmailChange(userId: string): Promise<{ email: string; expiresAt: Date } | null> {
  const sql = system();
  const [row] = await sql<{ newEmail: string; expiresAt: Date }[]>`
    SELECT new_email, expires_at FROM email_changes WHERE user_id = ${userId} AND expires_at > ${sql.now}`;
  return row ? { email: row.newEmail, expiresAt: new Date(row.expiresAt) } : null;
}

export async function cancelEmailChange(userId: string) {
  await system()`DELETE FROM email_changes WHERE user_id = ${userId}`;
}

/** The change a link confirms, while it can still be used (the page; spends nothing). */
export async function peekEmailChange(token: string): Promise<{ from: string; to: string } | null> {
  if (!isMailToken(token)) return null;
  const sql = system();
  const [row] = await sql<{ email: string; newEmail: string }[]>`
    SELECT u.email, c.new_email FROM email_changes c JOIN users u ON u.id = c.user_id
    WHERE c.token_hash = ${hash("email", token)} AND c.expires_at > ${sql.now} AND u.disabled_at IS NULL`;
  return row ? { from: row.email, to: row.newEmail } : null;
}

export type EmailChanged = { ok: true; userId: string; from: string; to: string } | { ok: false; reason: "invalid" | "taken" };

/**
 * Puts the new address on the account and spends the link. Password-reset links sent to the old
 * address stop working, and sign-ups waiting for the new address are dropped.
 */
export async function confirmEmailChange(token: string): Promise<EmailChanged> {
  if (!isMailToken(token)) return { ok: false, reason: "invalid" };
  try {
    return await withSystem(async (tx): Promise<EmailChanged> => {
      const key = hash("email", token);
      const [row] = await tx<{ userId: string; newEmail: string; expiresAt: Date; email: string }[]>`
        SELECT c.user_id, c.new_email, c.expires_at, u.email FROM email_changes c JOIN users u ON u.id = c.user_id
        WHERE c.token_hash = ${key} AND u.disabled_at IS NULL${tx.forUpdate("c")}`;
      const spent = await tx`DELETE FROM email_changes WHERE token_hash = ${key}`;
      if (!row || spent.count !== 1 || new Date(row.expiresAt).getTime() <= tx.now.getTime()) return { ok: false, reason: "invalid" };
      const [taken] = await tx`SELECT 1 FROM users WHERE lower(email) = ${row.newEmail} AND id <> ${row.userId}`;
      if (taken) return { ok: false, reason: "taken" };
      await tx`UPDATE users SET email = ${row.newEmail} WHERE id = ${row.userId}`;
      await tx`DELETE FROM password_resets WHERE user_id = ${row.userId}`;
      await tx`DELETE FROM pending_signups WHERE email = ${row.newEmail}`;
      return { ok: true, userId: row.userId, from: row.email, to: row.newEmail };
    });
  } catch (err) {
    // Someone signed up with the address at the same moment.
    if (dbErrorKind(err) === "unique") return { ok: false, reason: "taken" };
    throw err;
  }
}
