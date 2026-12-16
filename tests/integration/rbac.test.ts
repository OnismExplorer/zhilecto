import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { consoleAccess, hasPermission } from "@/features/admin/actor";
import { auditRetention, listAudit, pruneAudit, saveAuditRetention } from "@/features/admin/audit";
import { createInvite } from "@/features/admin/invites";
import { deleteRole, emailsWithPermission, listRoles, saveRole, setUserRoles, userRoles } from "@/features/admin/roles";
import { siteOverview } from "@/features/admin/overview";
import { createUserByAdmin, deleteUser, listUsers, setUserAdmin, setUserDisabled, signOutUser, userFilterInput } from "@/features/admin/users";
import { activeAnnouncements, dismissAnnouncement, listAnnouncements, saveAnnouncement } from "@/features/announcements/service";
import { reviewSharedModel } from "@/features/ai/model-settings";
import type { Permission } from "@/features/admin/permissions";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

async function superAdmin(label = "root") {
  const id = await createUser(label);
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${id})`);
  return id;
}

/** A role with these permissions, given to a new account; returns both. */
async function withRole(root: string, permissions: Permission[], label = "staff") {
  const roleId = await saveRole(root, null, { name: `${label}-${randomUUID().slice(0, 6)}`, permissions });
  const user = await createUser(label);
  await setUserRoles(root, user, { superAdmin: false, roles: [roleId] });
  return { roleId, user };
}

const filter = userFilterInput.parse({});

describe("roles and permissions", () => {
  it("let a role do exactly what it grants, checked inside each service", async () => {
    const root = await superAdmin();
    const { user: auditor } = await withRole(root, ["users.view", "audit.view"], "auditor");
    const plain = await createUser();

    expect((await listUsers(auditor, filter)).total).toBe(3);
    expect(await siteOverview(auditor)).toMatchObject({ users: { admins: 2 } });
    await expect(setUserDisabled(auditor, plain, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createInvite(auditor, { maxUses: 1, days: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveAnnouncement(auditor, null, { title: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveAuditRetention(auditor, { create: 30, update: 30, delete: 30 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(reviewSharedModel(auditor, plain, "approved", "")).rejects.toMatchObject({ code: "FORBIDDEN" });
    // The overview only shows the latest changes to those who may read the log.
    const { user: ops } = await withRole(root, ["announcements.manage"], "ops");
    expect((await siteOverview(ops)).recent).toEqual([]);
    expect((await siteOverview(auditor)).recent.length).toBeGreaterThan(0);

    // No role, or a role that grants nothing: no console at all.
    await expect(listUsers(plain, filter)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await withAdmin((tx) => consoleAccess(tx, plain))).toBeNull();
  });

  it("are checked again on every call, so a role taken away stops at once", async () => {
    const root = await superAdmin();
    const { user, roleId } = await withRole(root, ["invites.manage"]);
    await createInvite(user, { maxUses: 1, days: 1 });
    await setUserRoles(root, user, { superAdmin: false, roles: [] });
    await expect(createInvite(user, { maxUses: 1, days: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Deleting the role does the same to everyone who had it.
    await setUserRoles(root, user, { superAdmin: false, roles: [roleId] });
    expect(await withAdmin((tx) => hasPermission(tx, user, "invites.manage"))).toBe(true);
    await deleteRole(root, roleId);
    expect(await withAdmin((tx) => consoleAccess(tx, user))).toBeNull();
    // A disabled account has no access whatever its roles.
    const other = await withRole(root, ["invites.manage"]);
    await setUserDisabled(root, other.user, true);
    expect(await withAdmin((tx) => consoleAccess(tx, other.user))).toBeNull();
  });

  it("save roles with what their permissions need, under unique names, in the log", async () => {
    const root = await superAdmin();
    const id = await saveRole(root, null, { name: "客服", description: "回答用户问题", permissions: ["users.manage"] });
    let { roles } = await listRoles(root);
    expect(roles).toEqual([expect.objectContaining({ id, name: "客服", description: "回答用户问题", permissions: ["users.view", "users.manage"], members: [] })]);
    await expect(saveRole(root, null, { name: "客服", permissions: ["users.view"] })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(saveRole(root, null, { name: "空", permissions: [] })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(saveRole(root, null, { name: "坏", permissions: ["users.view", "root.everything"] })).rejects.toBeTruthy();

    await saveRole(root, id, { name: "客服组", permissions: ["users.view", "invites.manage"] });
    ({ roles } = await listRoles(root));
    expect(roles[0]).toMatchObject({ name: "客服组", permissions: ["users.view", "invites.manage"] });
    const log = (await withAdmin((tx) => listAudit(tx, { targetId: id }))).rows;
    expect(log.map((r) => r.action)).toEqual(["role.update", "role.create"]);
    expect(log[0].detail).toMatchObject({ renamed: "客服", added: ["invites.manage"], removed: ["users.manage"] });
  });

  it("only hand out permissions the giver holds", async () => {
    const root = await superAdmin();
    const { user: manager } = await withRole(root, ["roles.manage", "announcements.manage"], "manager");
    const target = await createUser();

    // Making or changing a role beyond one's own permissions is refused…
    await expect(saveRole(manager, null, { name: "越权", permissions: ["users.delete"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const strong = await saveRole(root, null, { name: "强", permissions: ["users.delete"] });
    await expect(saveRole(manager, strong, { name: "强", permissions: ["announcements.manage"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteRole(manager, strong)).rejects.toMatchObject({ code: "FORBIDDEN" });
    // …and so is giving such a role, or making a super administrator.
    await expect(setUserRoles(manager, target, { superAdmin: false, roles: [strong] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setUserRoles(manager, target, { superAdmin: true, roles: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Within them it works, and the log names the roles.
    const weak = await saveRole(manager, null, { name: "公告员", permissions: ["announcements.manage"] });
    await setUserRoles(manager, target, { superAdmin: false, roles: [weak] });
    expect(await withAdmin((tx) => consoleAccess(tx, target))).toMatchObject({ superAdmin: false, permissions: ["announcements.manage"], roles: ["公告员"] });
    const [entry] = (await withAdmin((tx) => listAudit(tx, { targetId: target }))).rows;
    expect(entry).toMatchObject({ action: "user.roles", detail: { added: ["公告员"], removed: [] } });
    // Nobody changes their own roles.
    await expect(setUserRoles(manager, manager, { superAdmin: false, roles: [] })).rejects.toMatchObject({ code: "CONFLICT" });
    // The page shows which roles exist and which the account has.
    expect((await withAdmin((tx) => userRoles(tx, target))).filter((r) => r.assigned).map((r) => r.name)).toEqual(["公告员"]);
  });

  it("never let a role act on an account with more permissions", async () => {
    const root = await superAdmin();
    const otherRoot = await superAdmin("root2");
    const { user: support } = await withRole(root, ["users.manage", "users.delete"], "support");
    const { user: auditor } = await withRole(root, ["users.view", "audit.view"], "auditor");
    const plain = await createUser();

    await expect(setUserDisabled(support, root, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteUser(support, otherRoot, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
    // The auditor can read the log, which support cannot: support may not touch the auditor.
    await expect(signOutUser(support, auditor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setUserDisabled(support, plain, true);
    // Super administrators are made by super administrators only.
    await expect(setUserAdmin(support, plain, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createUserByAdmin(support, { email: "new-admin@test.local", admin: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setUserAdmin(root, otherRoot, false);
    await setUserRoles(root, otherRoot, { superAdmin: true, roles: [] });
    expect((await withAdmin((tx) => consoleAccess(tx, otherRoot)))?.superAdmin).toBe(true);
  });

  it("find whom to email for a permission, super administrators included", async () => {
    const root = await superAdmin();
    const { user: watcher } = await withRole(root, ["errors.view"], "watcher");
    await withRole(root, ["announcements.manage"], "ops");
    const emails = await withAdmin((tx) => emailsWithPermission(tx, "errors.view"));
    const [rootEmail, watcherEmail] = await withAdmin(async (tx) =>
      Promise.all([root, watcher].map(async (id) => (await tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${id}`)[0].email)),
    );
    expect(emails.sort()).toEqual([rootEmail, watcherEmail].sort());
    await setUserDisabled(root, watcher, true);
    expect(await withAdmin((tx) => emailsWithPermission(tx, "errors.view"))).toEqual([rootEmail]);
  });
});

describe("announcements that cannot be closed", () => {
  it("stay up, first, for their whole window; closing one is refused", async () => {
    const root = await superAdmin();
    const user = await createUser();
    const normal = await saveAnnouncement(root, null, { title: "新功能" });
    const sticky = await saveAnnouncement(root, null, { title: "今晚维护", tone: "warning", dismissible: false, startsAt: new Date(Date.now() - 86400_000).toISOString() });
    expect((await withUser(user, (tx) => activeAnnouncements(tx))).map((a) => [a.title, a.dismissible])).toEqual([
      ["今晚维护", false],
      ["新功能", true],
    ]);
    await expect(withUser(user, (tx) => dismissAnnouncement(tx, sticky))).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(user, (tx) => dismissAnnouncement(tx, normal));
    expect((await withUser(user, (tx) => activeAnnouncements(tx))).map((a) => a.title)).toEqual(["今晚维护"]);
    expect((await listAnnouncements(root)).find((a) => a.id === sticky)).toMatchObject({ dismissible: false });

    // Made closable again, it can be closed; made sticky, it comes back for those who closed it.
    await saveAnnouncement(root, normal, { title: "新功能", dismissible: false });
    expect((await withUser(user, (tx) => activeAnnouncements(tx))).map((a) => a.title).sort()).toEqual(["今晚维护", "新功能"]);
    await saveAnnouncement(root, sticky, { title: "今晚维护", dismissible: true, startsAt: new Date(Date.now() - 86400_000).toISOString() });
    await withUser(user, (tx) => dismissAnnouncement(tx, sticky));
    expect((await withUser(user, (tx) => activeAnnouncements(tx))).map((a) => a.title)).toEqual(["新功能"]);
    const [created] = (await withAdmin((tx) => listAudit(tx, { targetId: sticky }))).rows.slice(-1);
    expect(created).toMatchObject({ action: "announcement.create", detail: { dismissible: false } });
  });
});

describe("audit log retention", () => {
  async function entry(actor: string, action: string, daysAgo: number) {
    await withAdmin((tx) => tx`
      INSERT INTO admin_audit_log (id, actor_id, actor_label, action, target_label, created_at)
      VALUES (${randomUUID()}, ${actor}, 'x', ${action}, '', ${new Date(Date.now() - daysAgo * 86400_000)})`);
  }
  const count = async (action: string) => Number((await withAdmin((tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM admin_audit_log WHERE action = ${action}`))[0].n);

  it("drops each kind of entry after its own time, and keeps those set to forever", async () => {
    const root = await superAdmin();
    expect(await withAdmin(auditRetention)).toEqual({ create: 365, update: 365, delete: 730 });
    await entry(root, "invite.create", 400);
    await entry(root, "invite.create", 100);
    await entry(root, "user.disable", 400);
    await entry(root, "user.delete", 400);
    await entry(root, "user.delete", 800);
    expect(await pruneAudit()).toEqual({ create: 1, update: 1, delete: 1 });
    expect([await count("invite.create"), await count("user.disable"), await count("user.delete")]).toEqual([1, 0, 1]);

    await saveAuditRetention(root, { create: 90, update: null, delete: 730 });
    await entry(root, "user.enable", 5000);
    // The change itself is an "update" entry, kept for good now.
    expect(await pruneAudit()).toEqual({ create: 1, update: 0, delete: 0 });
    expect(await count("user.enable")).toBe(1);
    const [change] = (await withAdmin((tx) => listAudit(tx, { action: "audit.retention" }))).rows;
    expect(change.detail).toMatchObject({ retention: { create: 90, update: null, delete: 730 }, before: { create: 365, update: 365, delete: 730 } });
  });

  it("refuses anything but the offered choices (never under 30 days)", async () => {
    const root = await superAdmin();
    await expect(saveAuditRetention(root, { create: 7, update: 365, delete: 730 })).rejects.toBeTruthy();
    await expect(saveAuditRetention(root, { create: 400, update: 365, delete: 730 })).rejects.toBeTruthy();
    await expect(saveAuditRetention(root, { create: 365 })).rejects.toBeTruthy();
    expect(await withAdmin(auditRetention)).toEqual({ create: 365, update: 365, delete: 730 });
  });
});
