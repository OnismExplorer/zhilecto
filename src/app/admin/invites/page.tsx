import type { Metadata } from "next";
import { Ticket } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/lib/time";
import { requireAdminPage } from "@/features/admin/guard";
import { listInvites, type InviteStatus } from "@/features/admin/invites";
import { deploymentMode } from "@/features/system/service";
import { CreateInvite, RevokeInvite } from "@/features/admin/components/invite-panel";

export const metadata: Metadata = { title: "邀请" };

const STATUS: Record<InviteStatus, { label: string; tone: "pine" | "neutral" | "warning" | "outline" }> = {
  active: { label: "可用", tone: "pine" },
  used: { label: "已用完", tone: "neutral" },
  expired: { label: "已过期", tone: "outline" },
  revoked: { label: "已作废", tone: "warning" },
};

export default async function AdminInvitesPage() {
  const admin = await requireAdminPage("invites.manage");
  const [invites, mode] = await Promise.all([listInvites(admin.id), deploymentMode()]);
  return (
    <div className="space-y-6">
      <PageHeader
        title="邀请"
        description={
          mode === "private"
            ? "站点是私人部署，不开放注册；拿到邀请链接的人仍然可以用邮箱注册。"
            : "站点已开放注册；邀请链接便于记录谁是被谁邀请来的。"
        }
      />
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="new-invite">
        <h2 id="new-invite" className="mb-4 font-semibold">生成邀请链接</h2>
        <CreateInvite inviter={admin.displayName} />
      </section>
      <section aria-labelledby="invite-list">
        <h2 id="invite-list" className="mb-3 text-meta font-medium text-ink-3">全部邀请</h2>
        {invites.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{i.note || "邀请链接"}</span>
                    <Badge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Badge>
                  </div>
                  <div className="text-xs text-ink-3">
                    {i.createdBy ?? "已删除的管理员"} 创建于 {formatDateTime(i.createdAt, "Asia/Shanghai")} · {i.status === "expired" ? "已于" : "有效至"} {formatDateTime(i.expiresAt, "Asia/Shanghai")}
                  </div>
                </div>
                <div className="tabular text-sm text-ink-2">
                  已用 {i.uses} / {i.maxUses}
                  {i.accounts > 0 && <span className="ml-2 text-xs text-ink-3">（{i.accounts} 个账号）</span>}
                </div>
                {i.status === "active" && <RevokeInvite id={i.id} label={i.note || "邀请链接"} />}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Ticket className="size-5" />} title="还没有邀请">
            生成的邀请链接会列在这里，可以查看使用次数或提前作废。
          </EmptyState>
        )}
      </section>
    </div>
  );
}
