import "server-only";
import { ActionFailure } from "@/lib/action-failure";
import type { Tx } from "@/lib/db";
import { ALL_PERMISSIONS, isPermission, PERMISSIONS, type ConsoleAccess, type Permission } from "./permissions";

export type AdminActor = { id: string; email: string; superAdmin: boolean; permissions: ReadonlySet<Permission> };

/**
 * An account's access to the console, or null when it has none (disabled, or no role with a
 * permission). Super administrators hold every permission.
 */
export async function consoleAccess(tx: Tx, userId: string): Promise<ConsoleAccess | null> {
  const [user] = await tx<{ superAdmin: number | boolean }[]>`
    SELECT CASE WHEN EXISTS (SELECT 1 FROM system_administrators a WHERE a.user_id = u.id) THEN 1 ELSE 0 END AS super_admin
    FROM users u WHERE u.id = ${userId} AND u.disabled_at IS NULL`;
  if (!user) return null;
  const superAdmin = Number(user.superAdmin) === 1 || user.superAdmin === true;
  const rows = await tx<{ name: string; permission: string | null }[]>`
    SELECT r.name, p.permission FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id
    LEFT JOIN admin_role_permissions p ON p.role_id = r.id
    WHERE ur.user_id = ${userId} ORDER BY r.name`;
  const roles = [...new Set(rows.map((r) => r.name))];
  const held = new Set(rows.map((r) => r.permission).filter(isPermission));
  const permissions = superAdmin ? [...ALL_PERMISSIONS] : ALL_PERMISSIONS.filter((p) => held.has(p));
  if (!superAdmin && !permissions.length) return null;
  return { superAdmin, permissions, roles };
}

export async function hasPermission(tx: Tx, userId: string, permission: Permission) {
  return (await consoleAccess(tx, userId))?.permissions.includes(permission) ?? false;
}

/**
 * The acting administrator, checked inside the transaction that does the work (and locked with it):
 * a member of the console, holding `permission` when one is given.
 */
export async function requireAdminActor(tx: Tx, adminId: string, permission?: Permission): Promise<AdminActor> {
  const [row] = await tx<{ id: string; email: string }[]>`SELECT id, email FROM users WHERE id = ${adminId} AND disabled_at IS NULL${tx.forShare()}`;
  const access = row ? await consoleAccess(tx, adminId) : null;
  // Like requireAdministrator: to anyone else the administrative services do not exist.
  if (!row || !access) throw new ActionFailure("NOT_FOUND", "仅管理员可以执行此操作。");
  if (permission && !access.permissions.includes(permission)) {
    throw new ActionFailure("FORBIDDEN", `你没有「${PERMISSIONS[permission].label}」权限，请联系超级管理员。`);
  }
  return { id: row.id, email: row.email, superAdmin: access.superAdmin, permissions: new Set(access.permissions) };
}

/** Super administrators only (making other super administrators, official banks). */
export async function requireSuperAdmin(tx: Tx, adminId: string): Promise<AdminActor> {
  const actor = await requireAdminActor(tx, adminId);
  if (!actor.superAdmin) throw new ActionFailure("FORBIDDEN", "只有超级管理员可以这样做。");
  return actor;
}

/**
 * Whether `actor` may act on an account with `target`'s access: never on a super administrator
 * unless a super administrator, nor on anyone holding a permission the actor lacks — so a role
 * cannot be used to lock out someone more trusted.
 */
export function outranks(actor: AdminActor, target: ConsoleAccess | null) {
  if (actor.superAdmin || !target) return true;
  if (target.superAdmin) return false;
  return target.permissions.every((p) => actor.permissions.has(p));
}

/**
 * Serializes changes to who administers the site (PostgreSQL and MySQL lock the membership; SQLite
 * transactions are serialized anyway), so two administrators removing each other at once cannot
 * leave the site without one.
 */
export async function lockAdministrators(tx: Tx) {
  await tx`SELECT user_id FROM system_administrators ORDER BY user_id${tx.forUpdate()}`;
}
