import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { ActionFailure } from "@/lib/action-failure";
import { hashPassword } from "@/lib/auth/password";
import { recentLogins, type LoginEvent } from "@/lib/auth/login-events";
import { withAdmin, type Tx } from "@/lib/db";
import { pointBalance } from "@/features/points/service";
import { listSessions, type DeviceSession } from "@/features/account/sessions";
import { audit, listAudit, type AuditEntry } from "./audit";
import { disableTotp } from "@/features/auth/two-factor";
import { notify } from "@/features/notifications/service";
import { consoleAccess, lockAdministrators, outranks, requireAdminActor, type AdminActor } from "./actor";
import { handOverGroups } from "@/features/groups/service";

/**
 * Accounts, as administrators see and manage them. Every function checks the acting
 * administrator's permission inside its transaction and writes the audit log in the same
 * transaction. Administrators cannot act on their own account here (that is what 账号与安全 is
 * for), which also means the last super administrator can never be removed from the console; nor
 * on an account holding permissions they lack (see outranks).
 */

export type UserStatus = "all" | "active" | "disabled" | "admin" | "reset";
export const USER_STATUSES: UserStatus[] = ["all", "active", "disabled", "admin", "reset"];

export const userFilterInput = z.object({
  q: z.string().trim().max(100).catch(""),
  status: z.enum(USER_STATUSES as [UserStatus, ...UserStatus[]]).catch("all"),
  page: z.coerce.number().int().min(1).max(10000).catch(1),
  size: z.coerce.number().int().refine((n) => [10, 20, 30, 50, 100].includes(n)).catch(20),
});
export type UserFilter = z.output<typeof userFilterInput>;

export type AdminUserRow = {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  createdAt: Date;
  disabledAt: Date | null;
  mustChangePassword: boolean;
  hasPassword: boolean;
  isAdmin: boolean;
  hasGithub: boolean;
  hasWechat: boolean;
  /** Two-step verification is on. */
  hasTotp: boolean;
  lastSeenAt: Date | null;
  /** Console roles (super administrators are `isAdmin`). */
  roles: string[];
};

const USER_COLUMNS = (tx: Tx) => tx`
  u.id, u.email, u.display_name, u.avatar_url, u.created_at, u.disabled_at, u.must_change_password,
  CASE WHEN u.password_hash IS NULL THEN 0 ELSE 1 END AS has_password,
  CASE WHEN EXISTS (SELECT 1 FROM system_administrators a WHERE a.user_id = u.id) THEN 1 ELSE 0 END AS is_admin,
  CASE WHEN EXISTS (SELECT 1 FROM oauth_accounts o WHERE o.user_id = u.id AND o.provider = 'github') THEN 1 ELSE 0 END AS has_github,
  CASE WHEN EXISTS (SELECT 1 FROM wechat_accounts w WHERE w.user_id = u.id) THEN 1 ELSE 0 END AS has_wechat,
  CASE WHEN EXISTS (SELECT 1 FROM user_totp t WHERE t.user_id = u.id AND t.enabled_at IS NOT NULL) THEN 1 ELSE 0 END AS has_totp,
  (SELECT max(s.last_seen_at) FROM auth_sessions s WHERE s.user_id = u.id) AS last_seen_at`;

/** Flags come back as 0/1 (one expression for every database); dates of aggregates as text on SQLite. */
function normalizeUser(r: Record<string, unknown>): AdminUserRow {
  const date = (v: unknown) => (v == null ? null : v instanceof Date ? v : new Date(String(v)));
  return {
    id: String(r.id),
    email: String(r.email),
    displayName: (r.displayName as string | null) ?? null,
    avatarUrl: (r.avatarUrl as string | null) ?? null,
    createdAt: date(r.createdAt)!,
    disabledAt: date(r.disabledAt),
    mustChangePassword: Boolean(r.mustChangePassword),
    hasPassword: Number(r.hasPassword) === 1 || r.hasPassword === true,
    isAdmin: Number(r.isAdmin) === 1 || r.isAdmin === true,
    hasGithub: Number(r.hasGithub) === 1 || r.hasGithub === true,
    hasWechat: Number(r.hasWechat) === 1 || r.hasWechat === true,
    hasTotp: Number(r.hasTotp) === 1 || r.hasTotp === true,
    lastSeenAt: date(r.lastSeenAt),
    roles: [],
  };
}

/** Attaches each account's console roles. */
async function withRoles(tx: Tx, rows: AdminUserRow[]) {
  if (!rows.length) return rows;
  const found = await tx<{ userId: string; name: string }[]>`
    SELECT ur.user_id, r.name FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id
    WHERE ur.user_id IN ${tx.in(rows.map((r) => r.id))} ORDER BY r.name`;
  return rows.map((r) => ({ ...r, roles: found.filter((f) => f.userId === r.id).map((f) => f.name) }));
}

export async function listUsers(adminId: string, filter: UserFilter): Promise<{ rows: AdminUserRow[]; total: number }> {
  return withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "users.view");
    const conds = [tx`1 = 1`];
    if (filter.q) conds.push(tx`(${tx.contains("u.email", filter.q)} OR ${tx.contains("u.display_name", filter.q)})`);
    if (filter.status === "active") conds.push(tx`u.disabled_at IS NULL`);
    if (filter.status === "disabled") conds.push(tx`u.disabled_at IS NOT NULL`);
    if (filter.status === "admin") {
      conds.push(tx`(EXISTS (SELECT 1 FROM system_administrators a WHERE a.user_id = u.id) OR EXISTS (SELECT 1 FROM admin_user_roles ur WHERE ur.user_id = u.id))`);
    }
    if (filter.status === "reset") conds.push(tx`u.must_change_password = ${true}`);
    const where = tx.join(conds, " AND ");
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM users u WHERE ${where}`;
    const rows = await tx<Record<string, unknown>[]>`
      SELECT ${USER_COLUMNS(tx)} FROM users u WHERE ${where}
      ORDER BY u.created_at DESC, u.id LIMIT ${filter.size} OFFSET ${(filter.page - 1) * filter.size}`;
    return { rows: await withRoles(tx, rows.map(normalizeUser)), total: Number(n) };
  });
}

export type AdminUserDetail = {
  user: AdminUserRow & { inviteNote: string | null };
  stats: { questions: number; knowledge: number; reviews: number; activeDays: number; lastActiveDay: string | null; points: number; exams: number };
  sessions: DeviceSession[];
  logins: LoginEvent[];
  history: AuditEntry[];
};

export async function userDetail(adminId: string, userId: string): Promise<AdminUserDetail | null> {
  const base = await withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "users.view");
    const [row] = await tx<Record<string, unknown>[]>`
      SELECT ${USER_COLUMNS(tx)}, i.note AS invite_note FROM users u LEFT JOIN invites i ON i.id = u.invite_id WHERE u.id = ${userId}`;
    if (!row) return null;
    return {
      user: { ...(await withRoles(tx, [normalizeUser(row)]))[0], inviteNote: (row.inviteNote as string | null) ?? null },
      sessions: await listSessions(userId, null, tx),
      logins: await recentLogins(userId, 20, tx),
      history: (await listAudit(tx, { targetId: userId, size: 20 })).rows,
    };
  });
  if (!base) return null;
  // Learning data is read in the account's own context (row level security on PostgreSQL).
  const stats = await withAdmin(async (tx) => {
    const count = async (q: PromiseLike<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
    const [days] = await tx<{ n: number; last: string | null }[]>`SELECT count(*) AS n, max(day) AS last FROM activity_days WHERE owner_id = ${userId} AND count > 0`;
    return {
      questions: await count(tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE owner_id = ${userId} AND archived_at IS NULL`),
      knowledge: await count(tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_items WHERE owner_id = ${userId} AND archived_at IS NULL`),
      reviews: await count(tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE owner_id = ${userId}`),
      exams: await count(tx<{ n: number }[]>`SELECT count(*) AS n FROM exams WHERE owner_id = ${userId} AND status = 'submitted'`),
      activeDays: Number(days?.n ?? 0),
      lastActiveDay: days?.last ?? null,
      points: await pointBalance(tx, userId),
    };
  }, userId);
  return { ...base, stats };
}

/** The account an administrator acts on: never their own, nor one with permissions the actor lacks. */
async function target(tx: Tx, actor: AdminActor, userId: string) {
  if (actor.id === userId) throw new ActionFailure("CONFLICT", "不能在后台修改自己的账号，请到「账号与安全」中操作。");
  const [row] = await tx<{ id: string; email: string; disabledAt: Date | null; isAdmin: number | boolean }[]>`
    SELECT u.id, u.email, u.disabled_at,
      CASE WHEN EXISTS (SELECT 1 FROM system_administrators a WHERE a.user_id = u.id) THEN 1 ELSE 0 END AS is_admin
    FROM users u WHERE u.id = ${userId}${tx.forUpdate("u")}`;
  if (!row) throw new ActionFailure("NOT_FOUND", "账号不存在。");
  if (!outranks(actor, await consoleAccess(tx, userId))) throw new ActionFailure("FORBIDDEN", "这个账号拥有你没有的管理权限，不能由你操作。");
  return { ...row, isAdmin: Number(row.isAdmin) === 1 || row.isAdmin === true };
}

async function signOutEverywhere(tx: Tx, userId: string) {
  const res = await tx`DELETE FROM auth_sessions WHERE user_id = ${userId}`;
  await tx`DELETE FROM auth_handoffs WHERE user_id = ${userId}`;
  return res.count;
}

/** Disabling signs the account out everywhere; it can no longer sign in until enabled again. */
export async function setUserDisabled(adminId: string, userId: string, disabled: boolean) {
  return withAdmin(async (tx) => {
    await lockAdministrators(tx);
    const actor = await requireAdminActor(tx, adminId, "users.manage");
    const u = await target(tx, actor, userId);
    if (Boolean(u.disabledAt) === disabled) return;
    await tx`UPDATE users SET disabled_at = ${disabled ? tx.now : null} WHERE id = ${userId}`;
    if (disabled) await signOutEverywhere(tx, userId);
    await audit(tx, actor, disabled ? "user.disable" : "user.enable", { id: userId, label: u.email });
  });
}

/** Makes or unmakes a super administrator (super administrators only; see also roles.ts). */
export async function setUserAdmin(adminId: string, userId: string, admin: boolean) {
  return withAdmin(async (tx) => {
    await lockAdministrators(tx);
    const actor = await requireAdminActor(tx, adminId);
    if (!actor.superAdmin) throw new ActionFailure("FORBIDDEN", "只有超级管理员可以任免超级管理员。");
    const u = await target(tx, actor, userId);
    if (u.isAdmin === admin) return;
    if (admin) {
      if (u.disabledAt) throw new ActionFailure("CONFLICT", "已禁用的账号不能设为管理员，请先启用。");
      await tx`INSERT INTO system_administrators (user_id) VALUES (${userId})`;
    } else {
      await tx`DELETE FROM system_administrators WHERE user_id = ${userId}`;
    }
    await audit(tx, actor, admin ? "user.grant_admin" : "user.revoke_admin", { id: userId, label: u.email });
  });
}

export async function signOutUser(adminId: string, userId: string) {
  return withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "users.manage");
    const u = await target(tx, actor, userId);
    const n = await signOutEverywhere(tx, userId);
    await audit(tx, actor, "user.sign_out", { id: userId, label: u.email }, { sessions: n });
    return n;
  });
}

// Letters and digits that cannot be mistaken for one another when read aloud or copied by hand.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function temporaryPassword() {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${pick()}-${pick()}-${pick()}`;
}

/**
 * Sets a one-time password (returned once, never stored or logged in clear) and signs the account
 * out everywhere; at the next sign-in it must choose its own password before anything else.
 */
export async function resetUserPassword(adminId: string, userId: string) {
  const password = temporaryPassword();
  const hash = await hashPassword(password);
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "users.manage");
    const u = await target(tx, actor, userId);
    if (u.disabledAt) throw new ActionFailure("CONFLICT", "账号已禁用，请先启用再重置密码。");
    await tx`UPDATE users SET password_hash = ${hash}, must_change_password = ${true} WHERE id = ${userId}`;
    await signOutEverywhere(tx, userId);
    await audit(tx, actor, "user.reset_password", { id: userId, label: u.email });
  });
  return password;
}

/** Deletes the account and everything it owns. The administrator retypes its email to confirm. */
export async function deleteUser(adminId: string, userId: string, confirmEmail: string) {
  await withAdmin(async (tx) => {
    await lockAdministrators(tx);
    const actor = await requireAdminActor(tx, adminId, "users.delete");
    const u = await target(tx, actor, userId);
    if (confirmEmail.trim().toLowerCase() !== u.email.toLowerCase()) {
      throw new ActionFailure("VALIDATION", "邮箱不一致。", { fieldErrors: { email: "请输入该账号的邮箱以确认" } });
    }
    await handOverGroups(tx, userId);
    await tx`DELETE FROM users WHERE id = ${userId}`;
    await audit(tx, actor, "user.delete", { id: userId, label: u.email });
  });
}

export const newUserInput = z.object({
  email: z.string().trim().toLowerCase().max(200, "邮箱过长").email("请输入有效的邮箱地址"),
  name: z.string().trim().max(50, "名称最多 50 字").default(""),
  admin: z.boolean().default(false),
});

/**
 * Creates an account with a one-time password (returned once): at its first sign-in it chooses
 * its own. For private deployments, alongside invite links.
 */
export async function createUserByAdmin(adminId: string, input: z.input<typeof newUserInput>) {
  const data = newUserInput.parse(input);
  const password = temporaryPassword();
  const hash = await hashPassword(password);
  const userId = await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "users.manage");
    if (data.admin && !actor.superAdmin) throw new ActionFailure("FORBIDDEN", "只有超级管理员可以新建超级管理员。");
    const [taken] = await tx`SELECT 1 FROM users WHERE lower(email) = ${data.email}`;
    if (taken) throw new ActionFailure("CONFLICT", "这个邮箱已经注册过了。", { fieldErrors: { email: "邮箱已被使用" } });
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO users (email, password_hash, display_name, must_change_password, created_at)
      VALUES (${data.email}, ${hash}, ${data.name || null}, ${true}, ${tx.now}) RETURNING id`;
    if (data.admin) await tx`INSERT INTO system_administrators (user_id) VALUES (${row.id})`;
    await audit(tx, actor, "user.create", { id: row.id, label: data.email }, data.admin ? { admin: true } : null);
    return row.id;
  });
  return { userId, password };
}

/**
 * Turns off an account's two-step verification (it lost its authenticator and its recovery
 * codes). The account is told, in case it did not ask for this.
 */
export async function resetUserTotp(adminId: string, userId: string) {
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "users.manage");
    const u = await target(tx, actor, userId);
    const [on] = await tx`SELECT 1 FROM user_totp WHERE user_id = ${userId} AND enabled_at IS NOT NULL`;
    if (!on) throw new ActionFailure("CONFLICT", "这个账号没有开启两步验证。");
    await disableTotp(userId, tx);
    await notify(tx, userId, {
      kind: "account",
      title: "两步验证已被管理员关闭",
      body: "现在只凭密码就能登录。如果这不是你请求的，请立即修改密码，并在「账号与安全」中重新开启两步验证。",
      href: "/manage/settings/account",
    });
    await audit(tx, actor, "user.reset_2fa", { id: userId, label: u.email });
  });
}
