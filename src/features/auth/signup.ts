import "server-only";
import { hashPassword } from "@/lib/auth/password";
import { ActionFailure } from "@/lib/action-failure";
import { dbErrorKind, withSystem, type Tx } from "@/lib/db";
import { deploymentMode } from "@/features/system/service";
import { claimInvite } from "@/features/admin/invites";

/**
 * Creates an email-and-password account through public sign-up, or through an invite link (which
 * also works on a private deployment and spends one of its uses in the same transaction). Refused
 * otherwise; returns null when the email is already registered (never a second account, and the
 * invite keeps its use).
 */
export async function signUpWithEmail(input: { email: string; password: string; name: string; invite?: string | null }): Promise<string | null> {
  if (!input.invite && (await deploymentMode()) !== "public") throw new ActionFailure("FORBIDDEN", "此站点为私人部署，不开放注册。");
  const email = input.email.trim().toLowerCase();
  const hash = await hashPassword(input.password);
  try {
    return await withSystem(async (tx) => {
      return insertAccount(tx, { email, passwordHash: hash, name: input.name, invite: input.invite ?? null });
    });
  } catch (err) {
    // Two sign-ups with the same email at once: the second finds it taken.
    if (dbErrorKind(err) === "unique") return null;
    throw err;
  }
}

/**
 * Inside a sign-up transaction: the new account's id, or null when the email is taken. Spends a
 * use of the invite, if any (and fails, saying why, when it cannot be used).
 */
export async function insertAccount(tx: Tx, input: { email: string; passwordHash: string; name: string | null; invite: string | null }): Promise<string | null> {
  const [taken] = await tx`SELECT 1 FROM users WHERE lower(email) = ${input.email}`;
  if (taken) return null;
  const inviteId = input.invite ? await claimInvite(tx, input.invite) : null;
  const [user] = await tx<{ id: string }[]>`
    INSERT INTO users (email, password_hash, display_name, invite_id) VALUES (${input.email}, ${input.passwordHash}, ${input.name?.trim() || null}, ${inviteId}) RETURNING id`;
  return user.id;
}
