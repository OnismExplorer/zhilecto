import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { ActionFailure, authed } from "@/lib/action";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import { withAdmin } from "@/lib/db";
import { consoleAccess } from "./actor";
import { PERMISSIONS, type ConsoleAccess, type Permission } from "./permissions";

/**
 * Access to the administration console (/admin), by role (see permissions.ts). Three layers, none
 * trusted alone:
 *  1. proxy.ts turns away requests without a session cookie (no database work);
 *  2. every /admin page calls requireAdminPage() with the permission it needs — not only the
 *     layout, which does not run again on client navigation between its pages;
 *  3. every action goes through adminAction(), and every service re-checks the permission inside
 *     its own transaction (requireAdminActor), so a role removed a moment ago stops there.
 * Visitors without any console permission get a plain 404: the console does not admit it exists.
 * Members missing a page's permission are sent to the overview, which says so.
 */
export const adminAccess = cache(async (): Promise<{ user: SessionUser; access: ConsoleAccess }> => {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  if (user.mustChangePassword) redirect("/password");
  const access = await withAdmin((tx) => consoleAccess(tx, user.id));
  if (!access) notFound();
  return { user, access };
});

export async function requireAdminPage(permission?: Permission): Promise<SessionUser> {
  const { user, access } = await adminAccess();
  if (permission && !access.permissions.includes(permission)) redirect(`/admin?denied=${encodeURIComponent(permission)}`);
  return user;
}

/** Wraps a server action of the console: signed in and a console member (holding `permission`, if given) at the time of the call. */
export function adminAction<T>(fn: (admin: SessionUser) => Promise<T>, permission?: Permission) {
  return authed(async (user) => {
    const access = user.mustChangePassword ? null : await withAdmin((tx) => consoleAccess(tx, user.id));
    if (!access) throw new ActionFailure("FORBIDDEN", "需要管理员权限。");
    if (permission && !access.permissions.includes(permission)) throw new ActionFailure("FORBIDDEN", `你没有「${PERMISSIONS[permission].label}」权限。`);
    return fn(user);
  });
}

export { lockAdministrators, requireAdminActor, requireSuperAdmin, type AdminActor } from "./actor";
