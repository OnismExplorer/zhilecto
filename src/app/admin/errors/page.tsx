import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { adminAccess, requireAdminPage } from "@/features/admin/guard";
import { adminListErrors } from "@/features/admin/errors";
import { ErrorFilter, ErrorList } from "@/features/admin/components/error-log";
import { alertStatus } from "@/features/admin/error-alerts";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "错误日志" };

const SIZE = 30;

export default async function AdminErrorsPage({ searchParams }: PageProps<"/admin/errors">) {
  const admin = await requireAdminPage("errors.view");
  const { access } = await adminAccess();
  const raw = await searchParams;
  const kind = raw.kind === "server" || raw.kind === "csp" ? raw.kind : null;
  const q = typeof raw.q === "string" ? raw.q.slice(0, 200) : "";
  const page = z.coerce.number().int().min(1).max(10000).catch(1).parse(raw.page);
  const [{ rows, total }, alerts] = await Promise.all([adminListErrors(admin.id, { kind, q, page, size: SIZE }), alertStatus()]);
  const params = { ...(kind ? { kind } : {}), ...(q ? { q } : {}) };
  return (
    <div className="space-y-6">
      <PageHeader
        title="错误日志"
        description="服务器处理请求时出的错，以及浏览器按内容安全策略拦下的内容，保留 30 天。用户报告的「错误编号」可以直接搜索。"
        actions={<ErrorFilter q={q} kind={kind ?? ""} canClear={access.permissions.includes("errors.clear")} />}
      />
      <p className="text-meta text-ink-3" data-testid="error-alert-status">
        {alerts.enabled
          ? `15 分钟内出现 ${alerts.threshold} 个及以上服务器错误时，会给能查看错误日志的管理员发邮件提醒（每小时最多一封）。${
              alerts.lastAt ? `上次提醒：${formatDateTime(alerts.lastAt, "Asia/Shanghai")}。` : "还没有发过提醒。"
            }`
          : alerts.mail
            ? "错误增多时的邮件提醒已关闭（ERROR_ALERT_THRESHOLD=0）。"
            : "没有配置邮件服务，错误增多时不会发邮件提醒。"}
      </p>
      <div className="rounded-2xl border border-line bg-surface px-5 py-2">
        <ErrorList rows={rows} />
      </div>
      <Pagination page={page} total={total} pageSize={SIZE} pageSizeOptions={[]} link={{ path: "/admin/errors", params }} />
    </div>
  );
}
