import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/shell/user-avatar";
import { formatAgo } from "@/lib/ago";
import { formatDate } from "@/lib/time";
import { withAdmin } from "@/lib/db";
import { adminAccess, requireAdminPage } from "@/features/admin/guard";
import { userDetail } from "@/features/admin/users";
import { userRoles } from "@/features/admin/roles";
import { UserRoles } from "@/features/admin/components/user-roles";
import { AuditList } from "@/features/admin/components/audit-list";
import { UserActions } from "@/features/admin/components/user-actions";
import { UserLimitsButton } from "@/features/ai/components/ai-limits";
import { limitsFor } from "@/features/ai/usage-report";
import { DeviceList } from "@/features/account/components/device-list";
import { LoginHistory } from "@/features/account/components/login-history";

export const metadata: Metadata = { title: "用户详情" };

export default async function AdminUserPage({ params }: PageProps<"/admin/users/[id]">) {
  const admin = await requireAdminPage("users.view");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const d = await userDetail(admin.id, id);
  if (!d) notFound();
  const { user: u, stats } = d;
  const { access } = await adminAccess();
  const can = (p: (typeof access.permissions)[number]) => access.permissions.includes(p);
  const roles = can("roles.manage") && u.id !== admin.id ? await withAdmin((tx) => userRoles(tx, u.id)) : null;
  const limits = can("ai.manage") ? await limitsFor(admin.id, u.id) : null;
  const now = new Date();
  const facts: [string, string][] = [
    ["注册时间", formatDate(u.createdAt, "Asia/Shanghai")],
    ["最近活跃", formatAgo(u.lastSeenAt, now)],
    ["登录方式", [u.hasPassword && "邮箱密码", u.hasGithub && "GitHub", u.hasWechat && "微信"].filter(Boolean).join("、") || "—"],
    ["两步验证", u.hasTotp ? "已开启" : "未开启"],
    ["注册来源", u.inviteNote !== null ? `邀请链接${u.inviteNote ? `（${u.inviteNote}）` : ""}` : "—"],
  ];
  const numbers: [string, number | string][] = [
    ["题目", stats.questions],
    ["知识点", stats.knowledge],
    ["复习次数", stats.reviews],
    ["学习天数", stats.activeDays],
    ["完成考试", stats.exams],
    ["积分", stats.points],
  ];
  return (
    <div className="space-y-6">
      <BackLink href="/admin/users">用户</BackLink>
      <header className="flex flex-wrap items-center gap-4">
        <UserAvatar name={u.displayName} email={u.email} url={u.avatarUrl} className="size-14 text-xl" />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            <span className="truncate">{u.displayName || u.email.split("@")[0]}</span>
            {u.isAdmin && <Badge tone="pine">超级管理员</Badge>}
            {u.roles.map((r) => (
              <Badge key={r} tone="outline">
                {r}
              </Badge>
            ))}
            {u.disabledAt && <Badge tone="warning">已禁用</Badge>}
            {u.mustChangePassword && <Badge>待改密码</Badge>}
          </h1>
          <p className="truncate text-sm text-ink-3">{u.email}</p>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="facts">
            <h2 id="facts" className="sr-only">账号信息</h2>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {facts.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 sm:block">
                  <dt className="text-xs text-ink-3">{k}</dt>
                  <dd className="sm:mt-0.5">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="numbers">
            <h2 id="numbers" className="mb-3 font-semibold">
              学习数据
              {stats.lastActiveDay && <span className="ml-2 text-xs font-normal text-ink-3">最近学习于 {stats.lastActiveDay}</span>}
            </h2>
            <dl className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {numbers.map(([k, v]) => (
                <div key={k} className="rounded-xl bg-paper-2/60 px-3 py-2.5">
                  <dt className="text-2xs text-ink-3">{k}</dt>
                  <dd className="tabular mt-1 text-lg font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="devices">
            <h2 id="devices" className="font-semibold">登录设备</h2>
            <DeviceList devices={d.sessions.map((s) => ({ ...s, current: false }))} now={now} />
          </section>
          <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="logins">
            <h2 id="logins" className="font-semibold">最近登录</h2>
            <LoginHistory items={d.logins} />
          </section>
        </div>
        <div className="space-y-4">
          {limits && (
            <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="ai-limits">
              <div className="flex items-center justify-between gap-3">
                <h2 id="ai-limits" className="font-semibold">AI 限额</h2>
                <UserLimitsButton user={{ id: u.id, name: u.displayName || u.email }} site={limits.site} own={limits.own} />
              </div>
              <p className="mt-1 text-sm text-ink-3">
                每小时 {limits.own.hourly ?? limits.site.hourly} 次，共享模型{(limits.own.daily ?? limits.site.daily) == null ? "每天不限" : `每天 ${limits.own.daily ?? limits.site.daily} 次`}
                {limits.own.hourly == null && limits.own.daily == null ? "（跟随全站）" : "（单独设置）"}
              </p>
            </section>
          )}
          {(can("users.manage") || can("users.delete") || u.id === admin.id) && (
            <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="manage">
              <h2 id="manage" className="font-semibold">管理</h2>
              <UserActions
                user={{ id: u.id, email: u.email, disabled: Boolean(u.disabledAt), totp: u.hasTotp, sessions: d.sessions.length }}
                self={u.id === admin.id}
                can={{ manage: can("users.manage"), delete: can("users.delete") }}
              />
            </section>
          )}
          {roles && (
            <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="roles">
              <h2 id="roles" className="mb-1 font-semibold">角色</h2>
              <UserRoles userId={u.id} email={u.email} roles={roles} superAdmin={u.isAdmin} actor={{ superAdmin: access.superAdmin, permissions: access.permissions }} />
            </section>
          )}
          {can("audit.view") && (
            <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="history">
              <h2 id="history" className="font-semibold">操作记录</h2>
              <AuditList rows={d.history} compact />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
