"use client";

import { clsx } from "clsx";
import { Activity, ArrowLeft, Bot, Bug, ChevronDown, Inbox, LayoutDashboard, Megaphone, MessageSquareWarning, ScrollText, ServerCog, ShieldCheck, Ticket, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { UserAvatar } from "@/components/shell/user-avatar";
import { PAGE_PERMISSION, type Permission } from "../permissions";

type Badges = { contributions: number; aiRequests: number; community: number };

const NAV = [
  { href: "/admin", label: "概览", icon: LayoutDashboard, exact: true },
  { href: "/admin/users", label: "用户", icon: Users },
  { href: "/admin/roles", label: "角色与权限", icon: ShieldCheck },
  { href: "/admin/invites", label: "邀请", icon: Ticket },
  { href: "/admin/announcements", label: "公告", icon: Megaphone },
  { href: "/admin/contributions", label: "投稿审核", icon: Inbox, badge: "contributions" as const },
  { href: "/admin/community", label: "社区审核", icon: MessageSquareWarning, badge: "community" as const },
  { href: "/admin/ai", label: "AI 模型", icon: Bot, badge: "aiRequests" as const },
  { href: "/admin/settings", label: "站点设置", icon: ServerCog },
  { href: "/admin/system", label: "系统状态", icon: Activity },
  { href: "/admin/audit", label: "操作日志", icon: ScrollText },
  { href: "/admin/errors", label: "错误日志", icon: Bug },
];

/**
 * The administration console's frame: its own navigation (a sidebar on wide screens; on phones a
 * scrolling row under the top bar plus 全部栏目, which lays every section out) and a way back to the app. It shows the sections this account's
 * roles allow, but only lays things out; access is decided on the server for every page and
 * action (features/admin/guard).
 */
export function AdminShell({
  admin,
  permissions,
  badges,
  children,
}: {
  admin: { email: string; displayName: string | null; avatarUrl: string | null; role: string };
  permissions: Permission[];
  badges: Badges;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const nav = NAV.filter(({ href }) => !(href in PAGE_PERMISSION) || permissions.includes(PAGE_PERMISSION[href as keyof typeof PAGE_PERMISSION]));
  const active = (href: string, exact?: boolean) => (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  const count = (key?: keyof Badges) => (key ? badges[key] : 0);
  // Narrow screens: the sections scroll in a row (the current one brought into view), and 全部栏目
  // lays them all out, so none is out of reach or out of sight.
  const [all, setAll] = useState(false);
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setAll(false);
  }
  const row = useRef<HTMLUListElement>(null);
  useEffect(() => {
    row.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);
  useEffect(() => {
    if (!all) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAll(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [all]);
  const current = nav.find(({ href, exact }) => active(href, exact));
  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-line bg-[color-mix(in_oklab,var(--paper-2)_55%,transparent)] px-3 py-5 lg:flex">
        <Link href="/admin" className="mb-6 flex items-center gap-2.5 px-2">
          <Image src="/brand/zhilecto-mark.png" alt="" width={26} height={20} />
          <span className="font-semibold tracking-wide">知拾</span>
          <span className="shrink-0 whitespace-nowrap rounded-md bg-pine px-1.5 py-px text-2xs font-medium text-on-pine">后台</span>
        </Link>
        <nav aria-label="后台导航" className="flex-1 space-y-0.5">
          {nav.map(({ href, label, icon: Icon, exact, badge }) => {
            const on = active(href, exact);
            const n = count(badge);
            return (
              <Link
                key={href}
                href={href}
                aria-current={on ? "page" : undefined}
                className={clsx(
                  "flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors",
                  on ? "bg-surface font-medium text-ink shadow-[0_1px_2px_rgb(var(--shade)/0.08),inset_0_1px_0_var(--edge-light)]" : "text-ink-2 hover:bg-surface/60 hover:text-ink",
                )}
              >
                <Icon className={clsx("size-4", on ? "text-pine" : "text-ink-3")} aria-hidden="true" />
                <span className="flex-1">{label}</span>
                {n > 0 && <span className="tabular shrink-0 whitespace-nowrap rounded-full bg-again px-1.5 text-2xs leading-5 text-white">{n}</span>}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line pt-4">
          <div className="mb-3 flex items-center gap-2.5 px-2">
            <UserAvatar name={admin.displayName} email={admin.email} url={admin.avatarUrl} className="size-8 text-sm" />
            <div className="min-w-0 text-xs">
              <div className="truncate font-medium text-ink">{admin.displayName || "管理员"}</div>
              <div className="truncate text-ink-3">{admin.email}</div>
              <div className="truncate text-pine" data-testid="admin-role">{admin.role}</div>
            </div>
          </div>
          <Link href="/today" className="flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-ink-2 hover:bg-surface/60 hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden="true" />
            返回应用
          </Link>
        </div>
      </aside>

      {/* Phones and narrow windows: a top bar and the sections in a scrolling row. */}
      <header className="sticky top-0 z-30 border-b border-line/80 bg-paper/90 backdrop-blur-md lg:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <Link href="/admin" className="flex items-center gap-2">
            <Image src="/brand/zhilecto-mark.png" alt="" width={24} height={18} />
            <span className="font-semibold">知拾</span>
            <span className="shrink-0 whitespace-nowrap rounded-md bg-pine px-1.5 py-px text-2xs font-medium text-on-pine">后台</span>
          </Link>
          <Link href="/today" className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 hover:bg-wash-2">
            <ArrowLeft className="size-4" aria-hidden="true" />
            返回应用
          </Link>
        </div>
        <div className="flex items-center gap-1 pb-2 pl-3 pr-2">
          <nav aria-label="后台导航" className="min-w-0 flex-1 overflow-x-auto [mask-image:linear-gradient(90deg,black_85%,transparent)] [scrollbar-width:none]">
            <ul ref={row} className="flex w-max gap-1 pr-12">
              {nav.map(({ href, label, exact, badge }) => {
                const on = active(href, exact);
                const n = count(badge);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={on ? "page" : undefined}
                      className={clsx("flex h-8 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap", on ? "bg-pine text-on-pine" : "text-ink-2 hover:bg-wash-2")}
                    >
                      {label}
                      {n > 0 && <span className={clsx("tabular text-2xs", on ? "text-on-pine/80" : "text-again")}>{n}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <button
            type="button"
            aria-expanded={all}
            aria-controls="admin-all-sections"
            onClick={() => setAll(!all)}
            className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-line-strong bg-surface px-2.5 text-sm text-ink-2 hover:text-ink"
          >
            全部栏目
            <span className="sr-only">（共 {nav.length} 个{current ? `，当前：${current.label}` : ""}）</span>
            <ChevronDown className={clsx("size-4 transition-transform motion-reduce:transition-none", all && "rotate-180")} aria-hidden="true" />
          </button>
        </div>
        {all && (
          <nav id="admin-all-sections" aria-label="全部后台栏目" className="border-t border-line/70 px-3 py-3">
            <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              {nav.map(({ href, label, icon: Icon, exact, badge }) => {
                const on = active(href, exact);
                const n = count(badge);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={on ? "page" : undefined}
                      onClick={() => setAll(false)}
                      className={clsx("flex h-10 items-center gap-2 rounded-lg px-3 text-sm", on ? "bg-surface font-medium text-ink shadow-[0_1px_2px_rgb(var(--shade)/0.08)]" : "text-ink-2 hover:bg-wash-2")}
                    >
                      <Icon className={clsx("size-4 shrink-0", on ? "text-pine" : "text-ink-3")} aria-hidden="true" />
                      <span className="truncate">{label}</span>
                      {n > 0 && <span className="tabular ml-auto text-2xs text-again">{n}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </header>

      <main className="lg:pl-56">
        <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-16 sm:px-6 lg:px-10 lg:pt-10">{children}</div>
      </main>
    </div>
  );
}
