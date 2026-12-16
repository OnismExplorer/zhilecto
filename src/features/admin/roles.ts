import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ActionFailure } from "@/lib/action-failure";
import { dbErrorKind, withAdmin, type Tx } from "@/lib/db";
import { audit } from "./audit";
import { consoleAccess, lockAdministrators, outranks, requireAdminActor, type AdminActor } from "./actor";
import { ALL_PERMISSIONS, isPermission, PERMISSIONS, withImplied, type Permission } from "./permissions";

/**
 * Roles of the console: named sets of permissions given to accounts. Whoever manages roles
 * (roles.manage) can only hand out what they hold themselves — a role with a permission they lack
 * can be neither made, changed, deleted, given nor taken away by them — and only super
 * administrators make other super administrators. Every change is in the audit log.
 */

export type RoleRow = {
  id: string;
  name: string;
  description: string;
  permissions: Permission[];
  members: { id: string; email: string; displayName: string | null }[];
  updatedAt: Date;
};

export const roleInput = z.object({
  name: z.string().trim().min(1, "请填写角色名称").max(30, "名称最多 30 字"),
  description: z.string().trim().max(200, "说明最多 200 字").default(""),
  permissions: z.array(z.string()).max(50).transform((list, ctx) => {
    const bad = list.filter((p) => !isPermission(p));
    if (bad.length) ctx.addIssue({ code: "custom", message: `未知权限：${bad.join("、")}` });
    return withImplied(list.filter(isPermission));
  }),
});

async function rolePermissions(tx: Tx, roleIds: string[]): Promise<Map<string, Permission[]>> {
  const map = new Map<string, Permission[]>(roleIds.map((id) => [id, []]));
  if (!roleIds.length) return map;
  const rows = await tx<{ roleId: string; permission: string }[]>`SELECT role_id, permission FROM admin_role_permissions WHERE role_id IN ${tx.in(roleIds)}`;
  for (const r of rows) if (isPermission(r.permission)) map.get(r.roleId)?.push(r.permission);
  // In catalog order, whatever order the database returns them in.
  for (const [id, list] of map) map.set(id, ALL_PERMISSIONS.filter((p) => list.includes(p)));
  return map;
}

function requireHolds(actor: AdminActor, permissions: Permission[], what: string) {
  const missing = permissions.filter((p) => !actor.permissions.has(p));
  if (missing.length) {
    throw new ActionFailure("FORBIDDEN", `${what}包含你没有的权限（${missing.map((p) => PERMISSIONS[p].label).join("、")}），只能由拥有这些权限的管理员操作。`);
  }
}

export async function listRoles(adminId: string): Promise<{ roles: RoleRow[]; superAdmins: RoleRow["members"] }> {
  return withAdmin(async (tx) => {
    await requireAdminActor(tx, adminId, "roles.manage");
    const roles = await tx<{ id: string; name: string; description: string; updatedAt: Date }[]>`
      SELECT id, name, description, updated_at FROM admin_roles ORDER BY created_at, name`;
    const perms = await rolePermissions(tx, roles.map((r) => r.id));
    const members = await tx<{ roleId: string; id: string; email: string; displayName: string | null }[]>`
      SELECT ur.role_id, u.id, u.email, u.display_name FROM admin_user_roles ur JOIN users u ON u.id = ur.user_id ORDER BY u.email`;
    const superAdmins = await tx<{ id: string; email: string; displayName: string | null }[]>`
      SELECT u.id, u.email, u.display_name FROM system_administrators a JOIN users u ON u.id = a.user_id ORDER BY u.email`;
    return {
      roles: roles.map((r) => ({
        ...r,
        updatedAt: new Date(r.updatedAt),
        permissions: perms.get(r.id) ?? [],
        members: members.filter((m) => m.roleId === r.id).map(({ id, email, displayName }) => ({ id, email, displayName })),
      })),
      superAdmins: [...superAdmins],
    };
  });
}

/** Creates (no id) or changes a role. */
export async function saveRole(adminId: string, id: string | null, input: unknown) {
  const data = roleInput.parse(input);
  if (!data.permissions.length) throw new ActionFailure("VALIDATION", "请至少选择一项权限。", { fieldErrors: { permissions: "请至少选择一项权限" } });
  try {
    return await withAdmin(async (tx) => {
      const actor = await requireAdminActor(tx, adminId, "roles.manage");
      requireHolds(actor, data.permissions, "这个角色");
      if (id) {
        const [old] = await tx<{ name: string }[]>`SELECT name FROM admin_roles WHERE id = ${id}${tx.forUpdate()}`;
        if (!old) throw new ActionFailure("NOT_FOUND", "角色不存在。");
        const before = (await rolePermissions(tx, [id])).get(id) ?? [];
        requireHolds(actor, before, "这个角色原有的权限");
        await tx`UPDATE admin_roles SET name = ${data.name}, description = ${data.description}, updated_at = ${tx.now} WHERE id = ${id}`;
        await tx`DELETE FROM admin_role_permissions WHERE role_id = ${id}`;
        for (const p of data.permissions) await tx`INSERT INTO admin_role_permissions (role_id, permission) VALUES (${id}, ${p})`;
        const added = data.permissions.filter((p) => !before.includes(p));
        const removed = before.filter((p) => !data.permissions.includes(p));
        await audit(tx, actor, "role.update", { id, label: data.name }, { ...(old.name !== data.name ? { renamed: old.name } : {}), added, removed });
        return id;
      }
      const newId = randomUUID();
      await tx`INSERT INTO admin_roles (id, name, description, created_at, updated_at) VALUES (${newId}, ${data.name}, ${data.description}, ${tx.now}, ${tx.now})`;
      for (const p of data.permissions) await tx`INSERT INTO admin_role_permissions (role_id, permission) VALUES (${newId}, ${p})`;
      await audit(tx, actor, "role.create", { id: newId, label: data.name }, { permissions: data.permissions });
      return newId;
    });
  } catch (err) {
    if (dbErrorKind(err) === "unique") throw new ActionFailure("CONFLICT", "已经有同名的角色。", { fieldErrors: { name: "已经有同名的角色" } });
    throw err;
  }
}

/** Deletes a role; its members lose what it gave them. */
export async function deleteRole(adminId: string, id: string) {
  await withAdmin(async (tx) => {
    const actor = await requireAdminActor(tx, adminId, "roles.manage");
    const [role] = await tx<{ name: string }[]>`SELECT name FROM admin_roles WHERE id = ${id}${tx.forUpdate()}`;
    if (!role) throw new ActionFailure("NOT_FOUND", "角色不存在。");
    requireHolds(actor, (await rolePermissions(tx, [id])).get(id) ?? [], "这个角色");
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM admin_user_roles WHERE role_id = ${id}`;
    await tx`DELETE FROM admin_roles WHERE id = ${id}`;
    await audit(tx, actor, "role.delete", { id, label: role.name }, { members: Number(n) });
  });
}

export const userRolesInput = z.object({ superAdmin: z.boolean(), roles: z.array(z.uuid()).max(50) });

/**
 * Sets an account's roles (and whether it is a super administrator). Not one's own account; only
 * roles within the actor's own permissions change hands; super administrators are made and
 * unmade by super administrators.
 */
export async function setUserRoles(adminId: string, userId: string, input: z.input<typeof userRolesInput>) {
  const data = userRolesInput.parse(input);
  await withAdmin(async (tx) => {
    await lockAdministrators(tx);
    const actor = await requireAdminActor(tx, adminId, "roles.manage");
    if (adminId === userId) throw new ActionFailure("CONFLICT", "不能修改自己的角色，请让另一位管理员操作。");
    const [u] = await tx<{ email: string; disabledAt: Date | null }[]>`SELECT email, disabled_at FROM users WHERE id = ${userId}${tx.forUpdate()}`;
    if (!u) throw new ActionFailure("NOT_FOUND", "账号不存在。");
    const before = await consoleAccess(tx, userId);
    if (!outranks(actor, before)) throw new ActionFailure("FORBIDDEN", "这个账号的权限比你多，不能修改它的角色。");

    const wasSuper = (await tx`SELECT 1 FROM system_administrators WHERE user_id = ${userId}`).length > 0;
    if (wasSuper !== data.superAdmin) {
      if (!actor.superAdmin) throw new ActionFailure("FORBIDDEN", "只有超级管理员可以任免超级管理员。");
      if (data.superAdmin && u.disabledAt) throw new ActionFailure("CONFLICT", "已禁用的账号不能设为管理员，请先启用。");
      if (data.superAdmin) await tx`INSERT INTO system_administrators (user_id) VALUES (${userId})`;
      else await tx`DELETE FROM system_administrators WHERE user_id = ${userId}`;
      await audit(tx, actor, data.superAdmin ? "user.grant_admin" : "user.revoke_admin", { id: userId, label: u.email });
    }

    const current = (await tx<{ roleId: string }[]>`SELECT role_id FROM admin_user_roles WHERE user_id = ${userId}`).map((r) => r.roleId);
    const wanted = [...new Set(data.roles)];
    const known = await tx<{ id: string; name: string }[]>`SELECT id, name FROM admin_roles WHERE id IN ${tx.in(wanted.length ? wanted : [userId])}`;
    if (known.length !== wanted.length) throw new ActionFailure("NOT_FOUND", "有角色已被删除，请刷新后重试。");
    const add = wanted.filter((r) => !current.includes(r));
    const remove = current.filter((r) => !wanted.includes(r));
    if (!add.length && !remove.length) return;
    const perms = await rolePermissions(tx, [...add, ...remove]);
    requireHolds(actor, [...perms.values()].flat(), "要分配或收回的角色");
    if (add.length && u.disabledAt) throw new ActionFailure("CONFLICT", "已禁用的账号不能分配角色，请先启用。");
    for (const r of add) await tx`INSERT INTO admin_user_roles (user_id, role_id, granted_by, granted_at) VALUES (${userId}, ${r}, ${actor.id}, ${tx.now})`;
    if (remove.length) await tx`DELETE FROM admin_user_roles WHERE user_id = ${userId} AND role_id IN ${tx.in(remove)}`;
    const names = new Map(known.map((r) => [r.id, r.name]));
    const removedNames = remove.length
      ? (await tx<{ id: string; name: string }[]>`SELECT id, name FROM admin_roles WHERE id IN ${tx.in(remove)}`).map((r) => r.name)
      : [];
    await audit(tx, actor, "user.roles", { id: userId, label: u.email }, { added: add.map((r) => names.get(r) ?? r), removed: removedNames });
  });
}

/** The roles an account has and could be given (the user page). */
export async function userRoles(tx: Tx, userId: string) {
  const all = await tx<{ id: string; name: string; description: string }[]>`SELECT id, name, description FROM admin_roles ORDER BY created_at, name`;
  const perms = await rolePermissions(tx, all.map((r) => r.id));
  const mine = new Set((await tx<{ roleId: string }[]>`SELECT role_id FROM admin_user_roles WHERE user_id = ${userId}`).map((r) => r.roleId));
  return all.map((r) => ({ ...r, permissions: perms.get(r.id) ?? [], assigned: mine.has(r.id) }));
}

/** Enabled accounts holding `permission` (super administrators included), by email. */
export async function emailsWithPermission(tx: Tx, permission: Permission): Promise<string[]> {
  const rows = await tx<{ email: string }[]>`
    SELECT u.email FROM users u WHERE u.disabled_at IS NULL AND (
      EXISTS (SELECT 1 FROM system_administrators a WHERE a.user_id = u.id)
      OR EXISTS (SELECT 1 FROM admin_user_roles ur JOIN admin_role_permissions p ON p.role_id = ur.role_id WHERE ur.user_id = u.id AND p.permission = ${permission}))
    ORDER BY u.email`;
  return rows.map((r) => r.email);
}
