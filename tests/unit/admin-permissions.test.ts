import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, isPermission, PAGE_PERMISSION, PERMISSION_GROUPS, PERMISSIONS, withImplied } from "@/features/admin/permissions";
import { actionsOf, AUDIT_ACTIONS, AUDIT_KINDS, auditKind, isAuditAction, retentionLabel, type AuditAction } from "@/features/admin/audit-labels";

describe("console permissions", () => {
  it("add what a permission needs, in catalog order", () => {
    expect(withImplied(["users.delete"])).toEqual(["users.view", "users.delete"]);
    expect(withImplied(["errors.clear", "roles.manage"])).toEqual(["users.view", "roles.manage", "errors.view", "errors.clear"]);
    expect(withImplied([])).toEqual([]);
  });

  it("are all in a group, and every console page needs a known one", () => {
    for (const p of ALL_PERMISSIONS) expect(PERMISSION_GROUPS).toContain(PERMISSIONS[p].group);
    for (const p of Object.values(PAGE_PERMISSION)) expect(isPermission(p)).toBe(true);
    expect(isPermission("users.view")).toBe(true);
    expect(isPermission("toString")).toBe(false);
  });
});

describe("audit log kinds", () => {
  it("put every action in exactly one kind", () => {
    const kinds = Object.keys(AUDIT_KINDS) as (keyof typeof AUDIT_KINDS)[];
    const all = kinds.flatMap((k) => actionsOf(k));
    expect(all.sort()).toEqual((Object.keys(AUDIT_ACTIONS) as AuditAction[]).sort());
    expect(auditKind("user.create")).toBe("create");
    expect(auditKind("role.update")).toBe("update");
    expect(auditKind("invite.revoke")).toBe("delete");
    expect(isAuditAction("user.reset_2fa")).toBe(true);
  });

  it("name the retention choices", () => {
    expect(retentionLabel(null)).toBe("永久保留");
    expect(retentionLabel(365)).toBe("一年");
    expect(retentionLabel(45)).toBe("45 天");
  });
});
