import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowRight, Bot, Bug, Inbox, KeyRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { formatBytes } from "@/features/attachments/media";
import { adminAccess } from "@/features/admin/guard";
import { isPermission, PERMISSIONS } from "@/features/admin/permissions";
import { siteOverview } from "@/features/admin/overview";
import { adminRecentErrors } from "@/features/admin/errors";
import { StatTile } from "@/features/admin/components/stat-tile";
import { DayBars } from "@/features/admin/components/day-bars";
import { AuditList } from "@/features/admin/components/audit-list";

export const metadata: Metadata = { title: "概览" };

export default async function AdminOverviewPage({ searchParams }: PageProps<"/admin">) {
  const { user: admin, access } = await adminAccess();
  const can = (p: (typeof access.permissions)[number]) => access.permissions.includes(p);
  const [o, errors] = await Promise.all([siteOverview(admin.id), can("errors.view") ? adminRecentErrors(admin.id) : null]);
  const { denied } = await searchParams;
  const todo = [
    can("contributions.review") && { n: o.pending.contributions, href: "/admin/contributions", icon: Inbox, label: "条投稿待审核" },
    can("ai.manage") && { n: o.pending.aiRequests, href: "/admin/ai", icon: Bot, label: "个 AI 模型申请待审批" },
    can("users.view") && { n: o.users.resets, href: "/admin/users?status=reset", icon: KeyRound, label: "个账号的临时密码尚未更换" },
    can("system.view") && { n: o.pending.problems, href: "/admin/system", icon: Activity, label: "项系统状态需要处理" },
    errors && { n: errors.server, href: "/admin/errors?kind=server", icon: Bug, label: "次服务器错误（近 24 小时）" },
  ].filter((t) => t && t.n > 0) as { n: number; href: string; icon: typeof Inbox; label: string }[];
  return (
    <div className="space-y-8">
      <PageHeader title="概览" description="整个站点的用户、活跃与资源，只统计数量，不涉及任何人的内容。" />
      {isPermission(denied) && !can(denied) && (
        <Alert tone="warning">你的角色没有「{PERMISSIONS[denied].label}」权限，看不到那个页面。需要的话，请联系超级管理员调整你的角色。</Alert>
      )}

      {todo.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {todo.map(({ n, href, icon: Icon, label }) => (
            <li key={href}>
              <Link href={href} className="group flex items-center gap-3 rounded-2xl border border-sun/40 bg-sun/10 px-4 py-3 text-sm hover:border-sun/70">
                <Icon className="size-4 text-ink-2" aria-hidden="true" />
                <span className="flex-1">
                  <span className="tabular font-semibold">{n}</span> {label}
                </span>
                <ArrowRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section aria-label="关键数字" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="用户" value={o.users.total} hint={`近 7 天新增 ${o.users.new7} · 近 30 天 ${o.users.new30}`} href={can("users.view") ? "/admin/users" : undefined} />
        <StatTile label="今日活跃学习者" value={o.active.today} hint={`近 7 天 ${o.active.week} · 近 30 天 ${o.active.month}`} />
        <StatTile label="题目 / 知识点" value={`${o.content.questions} / ${o.content.knowledge}`} hint={`共享题库 ${o.content.banks} 个`} />
        <StatTile label="附件与头像存储" value={formatBytes(o.storageBytes)} hint={`近 30 天调用 AI ${o.aiCalls30} 次`} />
      </section>

      <section aria-label="近 14 天" className="grid gap-3 lg:grid-cols-2">
        <DayBars title="每日活跃学习者" unit="人" data={o.series.map((d) => ({ day: d.day, value: d.active }))} />
        <DayBars title="每日新注册" unit="人" data={o.series.map((d) => ({ day: d.day, value: d.signups }))} />
      </section>

      <section className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {can("audit.view") ? (
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="font-semibold">最近操作</h2>
            <Link href="/admin/audit" className="text-sm text-pine hover:underline">
              全部日志
            </Link>
          </div>
          <AuditList rows={o.recent} compact />
        </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-line p-5 text-sm text-ink-3">你的角色：{access.superAdmin ? "超级管理员" : access.roles.join("、")}。最近操作只对有「操作日志」权限的管理员显示。</div>
        )}
        <div className="space-y-3">
          <StatTile label="管理员" value={o.users.admins} href={can("users.view") ? "/admin/users?status=admin" : undefined} />
          <StatTile label="已禁用账号" value={o.users.disabled} href={can("users.view") ? "/admin/users?status=disabled" : undefined} />
          <StatTile label="近 30 天登录设备" value={o.sessions} />
        </div>
      </section>
    </div>
  );
}
