import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { ActionFailure } from "@/lib/action-failure";
import { system, withSystem, type Tx } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/secret-box";
import { matchTotp, newTotpSecret, totpUri } from "@/lib/auth/totp";

/**
 * Two-step verification, chosen by each account: after the password (or GitHub), a sign-in also
 * needs the six-digit code from an authenticator app, or one of ten one-time recovery codes. The
 * authenticator secret is stored encrypted, recovery codes as hashes; a code (its time step) is
 * accepted once. Sign-ins through the WeChat mini program are not asked for a code: they are
 * bound to the WeChat account on the phone itself.
 */
export const RECOVERY_CODES = 10;
/** How long a sign-in waits for its code, and how many wrong codes it takes. */
export const CHALLENGE_TTL_MS = 10 * 60_000;
export const CHALLENGE_ATTEMPTS = 5;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// Lowercase letters and digits that cannot be mistaken for one another.
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");
export function newRecoveryCode() {
  const pick = () => Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `${pick()}-${pick()}`;
}
const recoveryHash = (code: string) => sha(`recovery:${normalizeRecovery(code)}`);

export async function totpEnabled(userId: string, sql: Tx = system()) {
  const [row] = await sql`SELECT 1 FROM user_totp WHERE user_id = ${userId} AND enabled_at IS NOT NULL`;
  return Boolean(row);
}

export async function twoFactorStatus(userId: string): Promise<{ enabled: boolean; since: Date | null; recoveryLeft: number }> {
  const sql = system();
  const [row] = await sql<{ enabledAt: Date | null }[]>`SELECT enabled_at FROM user_totp WHERE user_id = ${userId}`;
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*) AS n FROM user_recovery_codes WHERE user_id = ${userId} AND used_at IS NULL`;
  const since = row?.enabledAt ? new Date(row.enabledAt) : null;
  return { enabled: Boolean(since), since, recoveryLeft: since ? Number(n) : 0 };
}

/** Starts setting up (or starts again): a new secret, not yet in force, and its otpauth link. */
export async function startTotpSetup(userId: string, account: string) {
  const secret = newTotpSecret();
  await withSystem(async (tx) => {
    const [row] = await tx<{ enabledAt: Date | null }[]>`SELECT enabled_at FROM user_totp WHERE user_id = ${userId}${tx.forUpdate()}`;
    if (row?.enabledAt) throw new ActionFailure("CONFLICT", "两步验证已经开启。");
    await tx`DELETE FROM user_totp WHERE user_id = ${userId}`;
    await tx`INSERT INTO user_totp (user_id, secret, created_at) VALUES (${userId}, ${encryptSecret(secret)}, ${tx.now})`;
  });
  return { secret, uri: totpUri(secret, account) };
}

async function replaceRecoveryCodes(tx: Tx, userId: string) {
  const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
  await tx`DELETE FROM user_recovery_codes WHERE user_id = ${userId}`;
  for (const c of codes) await tx`INSERT INTO user_recovery_codes (user_id, code_hash) VALUES (${userId}, ${recoveryHash(c)})`;
  return codes;
}

/** Turns it on once the app shows the right code; returns the recovery codes (shown once). */
export async function confirmTotpSetup(userId: string, code: string): Promise<string[]> {
  return withSystem(async (tx) => {
    const [row] = await tx<{ secret: string; enabledAt: Date | null }[]>`SELECT secret, enabled_at FROM user_totp WHERE user_id = ${userId}${tx.forUpdate()}`;
    if (!row) throw new ActionFailure("NOT_FOUND", "请重新开始设置两步验证。");
    if (row.enabledAt) throw new ActionFailure("CONFLICT", "两步验证已经开启。");
    const step = matchTotp(decryptSecret(row.secret), code.replace(/\s/g, ""), tx.now.getTime());
    if (step === null) throw new ActionFailure("VALIDATION", "验证码不正确。", { fieldErrors: { code: "验证码不正确，请输入验证器 App 中显示的 6 位数字" } });
    await tx`UPDATE user_totp SET enabled_at = ${tx.now}, last_step = ${step} WHERE user_id = ${userId}`;
    return replaceRecoveryCodes(tx, userId);
  });
}

/**
 * Checks a second-step code: six digits from the app (each time step once), or an unused
 * recovery code (spent by this). False when wrong, or when the account has no two-step verification.
 */
export async function verifySecondFactor(userId: string, code: string, sql: Tx = system()): Promise<"totp" | "recovery" | null> {
  const clean = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(clean)) {
    const [row] = await sql<{ secret: string }[]>`SELECT secret FROM user_totp WHERE user_id = ${userId} AND enabled_at IS NOT NULL`;
    if (!row) return null;
    const step = matchTotp(decryptSecret(row.secret), clean, sql.now.getTime());
    if (step === null) return null;
    // Spends the step: the same code (or an earlier one) is refused from now on.
    const res = await sql`UPDATE user_totp SET last_step = ${step} WHERE user_id = ${userId} AND (last_step IS NULL OR last_step < ${step})`;
    return res.count === 1 ? "totp" : null;
  }
  if (normalizeRecovery(clean).length !== 10) return null;
  if (!(await totpEnabled(userId, sql))) return null;
  const res = await sql`UPDATE user_recovery_codes SET used_at = ${sql.now} WHERE user_id = ${userId} AND code_hash = ${recoveryHash(clean)} AND used_at IS NULL`;
  return res.count === 1 ? "recovery" : null;
}

/** New recovery codes (the old ones stop working); returns them, shown once. */
export async function regenerateRecoveryCodes(userId: string) {
  return withSystem(async (tx) => {
    if (!(await totpEnabled(userId, tx))) throw new ActionFailure("CONFLICT", "两步验证没有开启。");
    return replaceRecoveryCodes(tx, userId);
  });
}

/** Turns it off: the secret, the recovery codes and sign-ins waiting for a code go. */
export async function disableTotp(userId: string, sql: Tx = system()) {
  await sql`DELETE FROM user_totp WHERE user_id = ${userId}`;
  await sql`DELETE FROM user_recovery_codes WHERE user_id = ${userId}`;
  await sql`DELETE FROM login_challenges WHERE user_id = ${userId}`;
}

// ---- Sign-ins waiting for their code -------------------------------------------------------

export type ChallengeMethod = "password" | "github";
export type Challenge = { userId: string; email: string; method: ChallengeMethod; next: string | null; mustChangePassword: boolean };

/** A sign-in that passed its first step; returns the token for the browser's cookie. */
export async function createLoginChallenge(userId: string, method: ChallengeMethod, next: string | null) {
  const token = randomBytes(32).toString("base64url");
  const sql = system();
  await sql`DELETE FROM login_challenges WHERE expires_at < ${sql.now}`;
  await sql`
    INSERT INTO login_challenges (token_hash, user_id, method, next, created_at, expires_at)
    VALUES (${sha(token)}, ${userId}, ${method}, ${next}, ${sql.now}, ${new Date(sql.now.getTime() + CHALLENGE_TTL_MS)})`;
  return token;
}

export async function findLoginChallenge(token: string | undefined): Promise<Challenge | null> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const sql = system();
  const [row] = await sql<{ userId: string; email: string; method: ChallengeMethod; next: string | null; mustChangePassword: boolean }[]>`
    SELECT c.user_id, u.email, c.method, c.next, u.must_change_password FROM login_challenges c JOIN users u ON u.id = c.user_id
    WHERE c.token_hash = ${sha(token)} AND c.expires_at > ${sql.now} AND c.attempts < ${CHALLENGE_ATTEMPTS} AND u.disabled_at IS NULL`;
  return row ? { ...row, mustChangePassword: Boolean(row.mustChangePassword) } : null;
}

/** A wrong code; returns how many tries are left (0: the sign-in is over, start again). */
export async function failLoginChallenge(token: string) {
  const sql = system();
  await sql`UPDATE login_challenges SET attempts = attempts + 1 WHERE token_hash = ${sha(token)}`;
  const [row] = await sql<{ attempts: number }[]>`SELECT attempts FROM login_challenges WHERE token_hash = ${sha(token)}`;
  const left = row ? Math.max(0, CHALLENGE_ATTEMPTS - Number(row.attempts)) : 0;
  if (!left) await sql`DELETE FROM login_challenges WHERE token_hash = ${sha(token)}`;
  return left;
}

/** Spends the challenge (true only for the one request that does). */
export async function consumeLoginChallenge(token: string) {
  return (await system()`DELETE FROM login_challenges WHERE token_hash = ${sha(token)}`).count === 1;
}
