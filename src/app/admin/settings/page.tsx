import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { githubConfig } from "@/lib/auth/github";
import { requireAdminPage } from "@/features/admin/guard";
import { deploymentMode } from "@/features/system/service";
import { maintenanceSettings } from "@/features/system/maintenance";
import { MaintenanceSettings } from "@/features/system/components/maintenance-settings";
import { DeploymentSettings } from "@/features/system/components/deployment-settings";
import { withAdmin, withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { auditRetention } from "@/features/admin/audit";
import { AuditRetentionSettings } from "@/features/admin/components/audit-retention";

export const metadata: Metadata = { title: "站点设置" };

export default async function AdminSettingsPage() {
  const admin = await requireAdminPage("settings.manage");
  const [mode, retention, maintenance, tz] = await Promise.all([
    deploymentMode(),
    withAdmin(auditRetention),
    maintenanceSettings(),
    withUser(admin.id, async (tx) => (await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`)[0]?.timezone ?? "Asia/Shanghai"),
  ]);
  return (
    <div className="max-w-3xl">
      <PageHeader title="站点设置" description="是否开放注册、维护模式，以及操作日志保留多久。每次修改都会记入操作日志。" />
      <h2 className="mb-2 font-semibold">部署与注册</h2>
      <p className="mb-3 text-sm text-ink-3">决定陌生人能否在登录页自行注册。切换后立即对所有浏览器生效，已有账号不受影响。</p>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <DeploymentSettings mode={mode} githubSignup={githubConfig()?.signup ?? null} />
      </section>
      <p className="mt-4 text-sm text-ink-3">
        私人部署时，可以在
        <Link href="/admin/users" className="mx-1 text-pine hover:underline">用户</Link>
        中直接新建账号，或在
        <Link href="/admin/invites" className="mx-1 text-pine hover:underline">邀请</Link>
        中生成邀请链接。
      </p>
      <h2 className="mt-10 mb-2 scroll-mt-20 font-semibold" id="maintenance">维护模式</h2>
      <p className="mb-3 text-sm text-ink-3">
        升级、换数据库或排查问题时使用：其他用户仍可登录和浏览，但所有保存都会被拒绝。后台成员不受限制，方便先自己试用再开放。
      </p>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="maintenance">
        <MaintenanceSettings key={String(maintenance.on)} on={maintenance.on} message={maintenance.message} since={maintenance.since && formatDateTime(maintenance.since, tz)} />
      </section>
      <h2 className="mt-10 mb-2 font-semibold" id="audit-retention">操作日志保留</h2>
      <p className="mb-3 text-sm text-ink-3">
        按操作类型分别设置。超过保留时间的日志由定时任务自动删除，最短 30 天，所以任何改动都不能在当下就从日志里抹掉。
      </p>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="audit-retention">
        <AuditRetentionSettings initial={retention} />
      </section>
    </div>
  );
}
