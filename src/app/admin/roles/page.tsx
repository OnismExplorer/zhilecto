import type { Metadata } from "next";
import Link from "next/link";
import { Crown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { adminAccess, requireAdminPage } from "@/features/admin/guard";
import { listRoles } from "@/features/admin/roles";
import { PERMISSIONS } from "@/features/admin/permissions";
import { DeleteRole, RoleEditor } from "@/features/admin/components/role-editor";

export const metadata: Metadata = { title: "角色与权限" };

function Members({ list }: { list: { id: string; email: string; displayName: string | null }[] }) {
  if (!list.length) return <span className="text-ink-3">还没有账号</span>;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {list.map((m) => (
        <Link key={m.id} href={`/admin/users/${m.id}`} className="break-all text-pine hover:underline">
          {m.displayName || m.email}
        </Link>
      ))}
    </span>
  );
}

export default async function AdminRolesPage() {
  const admin = await requireAdminPage("roles.manage");
  const { access } = await adminAccess();
  const { roles, superAdmins } = await listRoles(admin.id);
  return (
    <div className="space-y-6">
      <PageHeader
        title="角色与权限"
        description="角色是一组后台权限，在用户详情页给账号分配。你只能创建、修改和分配自己拥有的权限。"
        actions={<RoleEditor held={access.permissions} />}
      />
      <ul className="space-y-3">
        <li className="rounded-2xl border border-pine/25 bg-pine-soft/40 p-4 sm:p-5" data-testid="role-super">
          <div className="flex flex-wrap items-center gap-2">
            <Crown className="size-4 text-pine" aria-hidden="true" />
            <span className="font-medium">超级管理员</span>
            <Badge tone="pine">内置</Badge>
            <span className="text-xs text-ink-3">拥有全部权限，并且只有超级管理员能任免超级管理员、设置官方题库。不能修改或删除。</span>
          </div>
          <div className="mt-2 text-sm">
            <Members list={superAdmins} />
          </div>
        </li>
        {roles.map((r) => {
          const mine = r.permissions.every((p) => access.permissions.includes(p));
          return (
            <li key={r.id} className="rounded-2xl border border-line bg-surface p-4 sm:p-5" data-testid="role-row">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.name}</span>
                    <span className="text-xs text-ink-3">{r.members.length} 人</span>
                  </div>
                  {r.description && <p className="mt-1 text-sm text-ink-2">{r.description}</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {r.permissions.map((p) => (
                      <Badge key={p} tone="outline">
                        {PERMISSIONS[p].label}
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-3 text-sm">
                    <Members list={r.members} />
                  </div>
                </div>
                {mine ? (
                  <div className="flex items-center gap-1">
                    <RoleEditor initial={{ id: r.id, name: r.name, description: r.description, permissions: r.permissions }} held={access.permissions} />
                    <DeleteRole id={r.id} name={r.name} members={r.members.length} />
                  </div>
                ) : (
                  <span className="text-xs text-ink-3">含有你没有的权限，不能修改</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
