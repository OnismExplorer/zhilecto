import type { Metadata } from "next";
import Link from "next/link";
import { clsx } from "clsx";
import { ChevronRight, Link2, UserPlus, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { UserAvatar } from "@/components/shell/user-avatar";
import { formatAgo } from "@/lib/ago";
import { formatDate } from "@/lib/time";
import { adminAccess, requireAdminPage } from "@/features/admin/guard";
import { listUsers, userFilterInput, type AdminUserRow, type UserStatus } from "@/features/admin/users";
import { CreateUser } from "@/features/admin/components/create-user";
import { UserSearch } from "@/features/admin/components/user-search";

export const metadata: Metadata = { title: "用户" };

const STATUS_LABEL: Record<UserStatus, string> = { all: "全部", active: "正常", disabled: "已禁用", admin: "管理员与角色", reset: "待改密码" };

export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  const admin = await requireAdminPage("users.view");
  const { access } = await adminAccess();
  const raw = await searchParams;
  const filter = userFilterInput.parse({ q: raw.q, status: raw.status, page: raw.page, size: raw.size });
  const { rows, total } = await listUsers(admin.id, filter);
  const href = (status: UserStatus) => {
    const p = new URLSearchParams();
    if (filter.q) p.set("q", filter.q);
    if (status !== "all") p.set("status", status);
    return `/admin/users${p.size ? `?${p}` : ""}`;
  };
  const params: Record<string, string> = {};
  if (filter.q) params.q = filter.q;
  if (filter.status !== "all") params.status = filter.status;
  const now = new Date();
  return (
    <div className="space-y-6">
      <PageHeader title="用户" description="查看和管理所有账号。对账号的每次改动都会记入操作日志。" actions={access.permissions.includes("users.manage") ? <CreateUser canMakeSuper={access.superAdmin} /> : undefined} />
      {(access.permissions.includes("users.manage") || access.permissions.includes("invites.manage")) && (
        // The two ways to add someone, side by side, so it is clear which to pick.
        <section aria-label="添加用户的两种方式" className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Link2 className="size-4 text-pine" aria-hidden="true" />
              邀请链接（推荐）
            </h2>
            <p className="mt-1 text-sm text-ink-3">把链接发给对方，对方用自己的邮箱注册、自己设密码。私人部署不开放注册时也能用。</p>
            {access.permissions.includes("invites.manage") && (
              <Link href="/admin/invites" className="mt-2 inline-block text-sm font-medium text-pine hover:underline">
                生成邀请链接
              </Link>
            )}
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <UserPlus className="size-4 text-pine" aria-hidden="true" />
              新建账号
            </h2>
            <p className="mt-1 text-sm text-ink-3">你填邮箱，系统生成一次性临时密码，由你交给对方；对方首次登录后要改密码。适合当面开通或对方收不到链接时。</p>
          </div>
        </section>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="按状态筛选" className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
          <ul className="inline-flex gap-1 rounded-xl border border-line bg-paper-2/60 p-1">
            {(Object.keys(STATUS_LABEL) as UserStatus[]).map((s) => (
              <li key={s}>
                <Link
                  href={href(s)}
                  aria-current={filter.status === s ? "page" : undefined}
                  className={clsx("flex h-8 items-center rounded-lg px-3 text-sm whitespace-nowrap", filter.status === s ? "bg-surface font-medium text-ink shadow-[0_1px_2px_rgb(var(--shade)/0.08)]" : "text-ink-3 hover:text-ink")}
                >
                  {STATUS_LABEL[s]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <UserSearch q={filter.q} status={filter.status} />
      </div>

      {rows.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {rows.map((u) => (
            <li key={u.id}>
              <UserRow u={u} self={u.id === admin.id} now={now} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<Users className="size-5" />} title={filter.q ? "没有找到匹配的账号" : "没有符合条件的账号"}>
          {filter.q ? "换个关键词试试，邮箱和名称都可以搜索。" : "换一个筛选条件看看。"}
        </EmptyState>
      )}
      <Pagination page={filter.page} total={total} pageSize={filter.size} defaultPageSize={20} link={{ path: "/admin/users", params }} unit="个账号" />
    </div>
  );
}

function UserRow({ u, self, now }: { u: AdminUserRow; self: boolean; now: Date }) {
  const methods = [u.hasPassword && "密码", u.hasGithub && "GitHub", u.hasWechat && "微信"].filter(Boolean).join(" · ");
  return (
    <Link href={`/admin/users/${u.id}`} className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-wash-2/60 sm:px-5">
      <UserAvatar name={u.displayName} email={u.email} url={u.avatarUrl} className={clsx("size-10 text-body", u.disabledAt && "opacity-50 grayscale")} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={clsx("truncate font-medium", u.disabledAt && "text-ink-3 line-through")}>{u.displayName || u.email.split("@")[0]}</span>
          {self && <Badge tone="outline">你</Badge>}
          {u.isAdmin && <Badge tone="pine">超级管理员</Badge>}
          {u.roles.map((r) => (
            <Badge key={r} tone="outline">
              {r}
            </Badge>
          ))}
          {u.disabledAt && <Badge tone="warning">已禁用</Badge>}
          {u.mustChangePassword && <Badge>待改密码</Badge>}
        </div>
        <div className="truncate text-xs text-ink-3">{u.email}</div>
      </div>
      <div className="hidden w-28 text-xs text-ink-3 md:block">{methods || "—"}</div>
      <div className="hidden w-32 shrink-0 text-right text-xs whitespace-nowrap text-ink-3 sm:block">
        <div>{formatAgo(u.lastSeenAt, now)}</div>
        <div className="mt-0.5">注册 {formatDate(u.createdAt, "Asia/Shanghai")}</div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}
