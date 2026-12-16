import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { withAdmin, withUser } from "@/lib/db";
import { localMidnight } from "@/lib/time";
import { getProfile } from "@/features/practice/service";
import Link from "next/link";
import { adminAccess, requireAdminPage } from "@/features/admin/guard";
import { auditRetention, listAudit } from "@/features/admin/audit";
import { AUDIT_KINDS, retentionLabel, type AuditKind } from "@/features/admin/audit-labels";
import { isAuditAction } from "@/features/admin/audit-labels";
import { AuditList } from "@/features/admin/components/audit-list";
import { AuditFilter } from "@/features/admin/components/audit-filter";

export const metadata: Metadata = { title: "操作日志" };

const SIZE = 30;

const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s))).nullable().catch(null);
const nextDay = (key: string) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export default async function AdminAuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const admin = await requireAdminPage("audit.view");
  const raw = await searchParams;
  const action = isAuditAction(raw.action) ? raw.action : null;
  const page = z.coerce.number().int().min(1).max(10000).catch(1).parse(raw.page);
  // Days are the administrator's own calendar days (their time zone), both ends included.
  let from = dayKey.parse(raw.from ?? null);
  let to = dayKey.parse(raw.to ?? null);
  if (from && to && from > to) [from, to] = [to, from];
  const tz = from || to ? (await withUser(admin.id, (tx) => getProfile(tx, admin.id))).timezone : null;
  const { rows, total } = await withAdmin((tx) =>
    listAudit(tx, { action, from: from && tz ? localMidnight(from, tz) : null, until: to && tz ? localMidnight(nextDay(to), tz) : null, page, size: SIZE }),
  );
  const [retention, { access }] = await Promise.all([withAdmin(auditRetention), adminAccess()]);
  const params = { ...(action ? { action } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) };
  return (
    <div className="space-y-6">
      <PageHeader
        title="操作日志"
        description="管理员做过的每一次改动：谁、什么时候、对什么。日志不能修改或手动删除，超过保留时间后自动清理。"
        actions={<AuditFilter action={action ?? ""} from={from ?? ""} to={to ?? ""} />}
      />
      <p className="text-meta text-ink-3" data-testid="audit-retention">
        保留时间：
        {(Object.keys(AUDIT_KINDS) as AuditKind[]).map((k) => `${AUDIT_KINDS[k].label} ${retentionLabel(retention[k])}`).join(" · ")}
        {access.permissions.includes("settings.manage") && (
          <Link href="/admin/settings#audit-retention" className="ml-2 text-pine hover:underline">
            修改
          </Link>
        )}
      </p>
      <div className="rounded-2xl border border-line bg-surface px-5 py-2">
        <AuditList rows={rows} />
      </div>
      <Pagination page={page} total={total} pageSize={SIZE} pageSizeOptions={[]} link={{ path: "/admin/audit", params }} />
    </div>
  );
}
