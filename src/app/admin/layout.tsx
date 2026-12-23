import type { Metadata } from "next";
import { withAdmin } from "@/lib/db";
import { adminAccess } from "@/features/admin/guard";
import { AdminShell } from "@/features/admin/components/admin-shell";
import { MaintenanceBanner } from "@/features/system/components/maintenance-banner";
import { queueCount } from "@/features/solutions/service";

export const metadata: Metadata = { title: { default: "后台", template: "%s · 后台 · 知拾" } };

/**
 * The administration console. The check here only frames the page (and shows only the sections
 * this account's roles allow); each page below repeats it (requireAdminPage), since a layout does
 * not run again when moving between its pages.
 */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { user: admin, access } = await adminAccess();
  const can = (p: (typeof access.permissions)[number]) => access.permissions.includes(p);
  const badges = await withAdmin(async (tx) => {
    const [c] = can("contributions.review") ? await tx<{ n: number }[]>`SELECT count(*) AS n FROM bank_contributions WHERE status = 'pending'` : [{ n: 0 }];
    const [a] = can("ai.manage") ? await tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_access_requests WHERE status = 'pending'` : [{ n: 0 }];
    const community = can("community.moderate") ? await queueCount(tx) : 0;
    return { contributions: Number(c.n), aiRequests: Number(a.n), community };
  });
  return (
    <AdminShell
      admin={{ email: admin.email, displayName: admin.displayName, avatarUrl: admin.avatarUrl, role: access.superAdmin ? "超级管理员" : access.roles.join("、") }}
      permissions={access.permissions}
      badges={badges}
    >
      <MaintenanceBanner userId={admin.id} className="mb-5" />
      {children}
    </AdminShell>
  );
}
