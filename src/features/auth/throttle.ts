import "server-only";
import { createHash } from "node:crypto";
import { system } from "@/lib/db";

/**
 * Login throttle stored in the database, so it holds across processes and instances:
 * at most 8 failures per email and 30 per client address within 10 minutes.
 */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_EMAIL = 8;
const MAX_PER_CLIENT = 30;

const keyOf = (kind: "email" | "client" | "signup" | `mail-${MailKind}` | `mail-${MailKind}-client`, value: string) => createHash("sha256").update(`${kind}:${value}`).digest("hex");

/** Sign-ups from one client address: at most this many per 10 minutes (kept with the login attempts). */
const MAX_SIGNUPS_PER_CLIENT = 5;

export async function allowSignup(client: string): Promise<boolean> {
  const sql = system();
  const since = new Date(sql.now.getTime() - WINDOW_MS);
  const [row] = await sql<{ n: number }[]>`SELECT count(*) AS n FROM login_attempts WHERE key_hash = ${keyOf("signup", client)} AND attempted_at > ${since}`;
  return Number(row.n) < MAX_SIGNUPS_PER_CLIENT;
}

export async function recordSignup(client: string) {
  const sql = system();
  await sql`INSERT INTO login_attempts (key_hash, attempted_at) VALUES (${keyOf("signup", client)}, ${sql.now})`;
}

export async function allowLoginAttempt(email: string, client: string): Promise<boolean> {
  const sql = system();
  const since = new Date(sql.now.getTime() - WINDOW_MS);
  const [row] = await sql<{ byEmail: number; byClient: number }[]>`
    SELECT
      count(*) FILTER (WHERE key_hash = ${keyOf("email", email)}) AS by_email,
      count(*) FILTER (WHERE key_hash = ${keyOf("client", client)}) AS by_client
    FROM login_attempts
    WHERE key_hash IN ${sql.in([keyOf("email", email), keyOf("client", client)])} AND attempted_at > ${since}`;
  return row.byEmail < MAX_PER_EMAIL && row.byClient < MAX_PER_CLIENT;
}

export async function recordLoginFailure(email: string, client: string) {
  const sql = system();
  await sql`
    INSERT INTO login_attempts (key_hash, attempted_at)
    VALUES (${keyOf("email", email)}, ${sql.now}), (${keyOf("client", client)}, ${sql.now})`;
  // Housekeeping: old attempts are irrelevant to the window.
  if (Math.random() < 0.05) {
    await sql`DELETE FROM login_attempts WHERE attempted_at < ${new Date(sql.now.getTime() - 24 * 3600_000)}`;
  }
}

export async function resetLoginFailures(email: string) {
  await system()`DELETE FROM login_attempts WHERE key_hash = ${keyOf("email", email)}`;
}

/**
 * Messages sent on request (reset links, sign-up confirmations, email changes): at most 3 per address and 10 per
 * client address within 10 minutes, so the forms cannot be used to flood someone's inbox.
 */
export type MailKind = "reset" | "signup" | "email";
const MAX_MAIL_PER_EMAIL = 3;
const MAX_MAIL_PER_CLIENT = 10;

export async function allowMail(kind: MailKind, email: string, client: string): Promise<boolean> {
  const sql = system();
  const since = new Date(sql.now.getTime() - WINDOW_MS);
  const byEmail = keyOf(`mail-${kind}`, email.trim().toLowerCase());
  const byClient = keyOf(`mail-${kind}-client`, client);
  const [row] = await sql<{ byEmail: number; byClient: number }[]>`
    SELECT
      count(*) FILTER (WHERE key_hash = ${byEmail}) AS by_email,
      count(*) FILTER (WHERE key_hash = ${byClient}) AS by_client
    FROM login_attempts
    WHERE key_hash IN ${sql.in([byEmail, byClient])} AND attempted_at > ${since}`;
  return Number(row.byEmail) < MAX_MAIL_PER_EMAIL && Number(row.byClient) < MAX_MAIL_PER_CLIENT;
}

export async function recordMail(kind: MailKind, email: string, client: string) {
  const sql = system();
  await sql`
    INSERT INTO login_attempts (key_hash, attempted_at)
    VALUES (${keyOf(`mail-${kind}`, email.trim().toLowerCase())}, ${sql.now}), (${keyOf(`mail-${kind}-client`, client)}, ${sql.now})`;
}
