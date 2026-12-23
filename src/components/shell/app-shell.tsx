"use client";

import { clsx } from "clsx";
import { Glide } from "@/components/ui/glide";
import { Bell as BellIcon, ChevronDown, ServerCog, Search, SlidersHorizontal } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { PageTransition } from "@/components/ui/effects";
import { PILL_STYLE, useSlidingPill } from "@/components/ui/choice";
import { Keys, useModKey } from "@/components/ui/kbd";
import { CommandPaletteProvider, useCommandPalette } from "./command-palette";
import { LiveRefresh, OfflineBanner, RefreshOnFocus } from "./connectivity";
import { OfflineSync } from "./pwa";
import { LogoutButton } from "./logout-button";
import { UserProvider, type ClientUser } from "./user-context";
import { UserAvatar } from "./user-avatar";
import { ToolDock } from "./tool-dock";
import { TabBar } from "./tab-bar";
import { MiniGlass, type TodayProgress } from "./today-glass";
import { RewardLayer } from "@/features/rewards/components/reward-layer";
import { arrange, type SidebarLayout } from "@/lib/sidebar";
import { Tooltip } from "@/components/ui/tooltip";
import { SIDEBAR_GROUPS } from "./sidebar-items";
import { SidebarCustomizer, useSidebarLayout } from "./sidebar-customize";
import { scrollArea } from "@/components/ui/scroll-area";

const ALL = SIDEBAR_GROUPS.flatMap((g) => g.items);

const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
/** The most specific item that contains the current page (so /manage/ai is AI 助手, not 管理). */
function activeHref(pathname: string, hrefs: string[]) {
  return hrefs.filter((h) => matches(pathname, h)).sort((a, b) => b.length - a.length)[0] ?? null;
}

function Brand({ rail }: { /** Only the mark while the sidebar is narrow. */ rail?: boolean }) {
  return (
    <Link href="/today" className={clsx("flex items-center gap-2.5 rounded-lg", rail && "max-lg:justify-center")} aria-label="知拾 首页">
      <span className="brand-mark inline-flex"><Image src="/brand/zhilecto-mark.png" alt="" width={30} height={23} priority /></span>
      <span className={clsx("text-lead font-semibold tracking-[0.08em] text-ink", rail && "max-lg:hidden")}>知拾</span>
    </Link>
  );
}

/** The signed-in account's place in the site console, when it has one. */
export type SiteAdmin = { role: string } | null;

export function AppShell({ user, unread = 0, today, siteAdmin = null, sidebar, notice, children }: { user: ClientUser; unread?: number; today: TodayProgress; siteAdmin?: SiteAdmin; sidebar: SidebarLayout; /** Above every page (维护模式). */ notice?: ReactNode; children: ReactNode }) {
  return (
    <CommandPaletteProvider>
      <Shell user={user} unread={unread} today={today} siteAdmin={siteAdmin} sidebar={sidebar} notice={notice}>
        {children}
      </Shell>
    </CommandPaletteProvider>
  );
}

function Avatar({ user, small }: { user: ClientUser; small?: boolean }) {
  return <UserAvatar name={user.displayName} email={user.email} url={user.avatarUrl} frame={user.avatarFrame} className={small ? "size-8 text-sm" : "size-9 text-body"} />;
}

/** Notifications, with the number not yet read. */
function NotificationBell({ unread, className }: { unread: number; className?: string }) {
  return (
    <Link href="/notifications" aria-label={unread ? `通知（${unread} 条未读）` : "通知"} className={clsx("zl-press relative flex items-center justify-center rounded-full text-ink-2 hover:bg-wash-2", className)}>
      <BellIcon className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span className="tabular absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-again px-1 text-[10px] leading-none font-semibold text-white ring-2 ring-paper">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}

function Shell({ user, unread, today, siteAdmin, sidebar, notice, children }: { user: ClientUser; unread: number; today: TodayProgress; siteAdmin: SiteAdmin; sidebar: SidebarLayout; notice?: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const openSearch = useCommandPalette();
  const modKey = useModKey();
  const sideActive = activeHref(pathname, ALL.map((i) => i.href));
  const [layout, setLayout] = useSidebarLayout(sidebar, user.id);
  const [customizing, setCustomizing] = useState(false);
  // What the account keeps on show, in its order; a folded section still shows the page one is on.
  const groups = SIDEBAR_GROUPS.map((g) => {
    const items = arrange(g.items, layout.order).filter((i) => !layout.hidden.includes(i.href));
    const folded = !!g.label && layout.folded.includes(g.id);
    return { ...g, folded, items, shown: folded ? items.filter((i) => i.href === sideActive) : items };
  }).filter((g) => g.items.length > 0);
  const fold = (id: string) => void setLayout({ ...layout, folded: layout.folded.includes(id) ? layout.folded.filter((x) => x !== id) : [...layout.folded, id] });
  const sideNav = useRef<HTMLElement>(null);
  const sidePill = useRef<HTMLSpanElement>(null);
  // The pill travels within a section (进阶 → 进阶); between sections it simply appears on the new item.
  useSlidingPill(sideNav, sidePill, `[data-nav="${sideActive}"]`, [sideActive, layout], (from, to) => from.parentElement === to.parentElement);
  return (
    <UserProvider user={user}>
      <OfflineBanner />
      <RefreshOnFocus />
      <LiveRefresh />
      <OfflineSync user={{ id: user.id, displayName: user.displayName }} />
      <div className="min-h-dvh">
        {/* The sidebar: full on desktops, a narrow rail (icons with small labels) on tablets. */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-19 flex-col overflow-hidden border-r border-line bg-[color-mix(in_oklab,var(--paper-2)_45%,transparent)] px-1.5 py-4 md:flex lg:w-60 lg:px-4 lg:py-6 lg:short:py-4 print:hidden">
          <div className="relative lg:px-2">
            <Brand rail />
            <p className="mt-2 text-xs tracking-wide text-ink-3 max-lg:hidden">拾起点滴，积累成知</p>
            {/* A horizon drawn in hairlines beside the name: far hills, a rising sun, two pines. */}
            <svg viewBox="130 4 110 40" className="pointer-events-none absolute -top-2 -right-4 h-10 w-[110px] max-lg:hidden [mask-image:linear-gradient(90deg,transparent,black_35%,black_88%,transparent)]" aria-hidden="true" focusable="false">
              <clipPath id="zl-side-sky">
                <path d="M0 36c26-10 44-14 70-6s40 6 62-4 42-14 66-4 30 10 42 8V0H0z" />
              </clipPath>
              <circle cx="206" cy="21" r="7.5" clipPath="url(#zl-side-sky)" fill="color-mix(in oklab, var(--sun) 22%, transparent)" stroke="color-mix(in oklab, var(--sun) 75%, transparent)" strokeWidth="1" />
              <path d="M0 36c26-10 44-14 70-6s40 6 62-4 42-14 66-4 30 10 42 8" fill="none" stroke="color-mix(in oklab, var(--jade) 55%, transparent)" strokeWidth="1" />
              <path d="M0 44c34-8 60-10 92-3s58 4 84-3 46-4 64 1" fill="none" stroke="color-mix(in oklab, var(--pine) 38%, transparent)" strokeWidth="1" />
              <path d="M156 26l-3.6 6h1.8l-3.4 6h4.2v3h2v-3h4.2l-3.4-6h1.8zM166 31l-2.8 4.6h1.4l-2.6 4.6h3.2v2h1.6v-2h3.2l-2.6-4.6h1.4z" fill="color-mix(in oklab, var(--pine) 42%, transparent)" />
              <path d="M176 13q3-2 5 1q2-3 5-1M189 8q2-1.5 3.6.6q1.6-2 3.6-.6" fill="none" stroke="color-mix(in oklab, var(--ink-3) 60%, transparent)" strokeWidth="0.9" strokeLinecap="round" />
            </svg>
          </div>
          <button
            type="button"
            onClick={openSearch}
            data-tour="search"
            aria-label="搜索"
            className="zl-press relative mt-3 flex size-11 shrink-0 items-center justify-center gap-2.5 self-center lg:mt-6 lg:h-9 lg:w-full lg:short:mt-4 rounded-tile border border-line-strong bg-surface lg:px-3 text-sm text-ink-3 shadow-[0_1px_2px_rgb(var(--shade)/0.04)] hover:border-[color-mix(in_oklab,var(--ink)_22%,var(--line-strong))] hover:text-ink-2"
          >
            <Search className="size-[18px] lg:size-4" aria-hidden="true" />
            <span className="flex-1 text-left max-lg:hidden">搜索…</span>
            <span className="contents max-lg:hidden">
              <Keys keys={[modKey, "K"]} />
            </span>
          </button>
          <nav ref={sideNav} className={clsx("relative mt-3 flex min-h-0 flex-col gap-0.5 lg:mt-5 lg:short:mt-3 lg:short:gap-0", scrollArea())} aria-label="主导航">
            <Glide hover className="rounded-tile bg-wash-2" />
            <span
              ref={sidePill}
              aria-hidden="true"
              className="zl-track-pill absolute top-0 left-0 rounded-tile"
              style={PILL_STYLE}
            />
            {groups.map((g, gi) => (
              <div key={g.id} role={g.label ? "group" : undefined} aria-label={g.label} className={clsx("flex flex-col gap-0.5 lg:short:gap-0", gi > 0 && "mt-2 max-lg:border-t max-lg:border-line max-lg:pt-1.5 lg:mt-4 lg:short:mt-2")}>
                {g.label && (
                  <button
                    type="button"
                    onClick={() => fold(g.id)}
                    aria-expanded={!g.folded}
                    className="group/fold relative z-10 flex shrink-0 items-center gap-1 rounded-md max-lg:h-7 max-lg:justify-center lg:px-3 lg:pb-1 text-left text-2xs font-medium tracking-[0.14em] text-ink-3 outline-none hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-pine/40"
                  >
                    {g.label}
                    <ChevronDown className={clsx("size-3 transition-[rotate,opacity] duration-200", g.folded ? "-rotate-90" : "lg:opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100")} aria-hidden="true" />
                  </button>
                )}
                {g.shown.map(({ href, label, icon: Icon }) => {
                  const active = href === sideActive;
                  const isToday = href === "/today";
                  return (
                    <Link
                      key={href}
                      href={href}
                      data-nav={href}
                      data-glide
                      data-reward-target={href === "/points" ? "" : undefined}
                      data-tour={isToday ? "side-today" : undefined}
                      aria-current={active ? "page" : undefined}
                      aria-label={isToday ? `今日，已学 ${today.count} / ${today.goal} 次` : undefined}
                      className={clsx(
                        "group relative z-10 flex h-[3.25rem] shrink-0 flex-col items-center justify-center gap-1 rounded-tile text-3xs leading-none transition-colors duration-200 lg:h-9 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm lg:short:h-8",
                        active ? "font-medium text-ink" : "text-ink-2 hover:text-ink",
                      )}
                    >
                      {isToday ? (
                        <MiniGlass progress={today} skin={user.glassSkin} active={active} />
                      ) : (
                        <Icon className={clsx("size-5 transition-[transform,color] duration-500 [transition-timing-function:var(--spring-bouncy)]", active ? "-rotate-6 text-pine" : "text-ink-3 group-hover:text-ink-2")} aria-hidden="true" />
                      )}
                      <span aria-hidden={isToday || undefined}>{label}</span>
                      {isToday && (
                        <span className="tabular ml-auto text-2xs text-ink-3 max-lg:hidden" aria-hidden="true">
                          {Math.min(today.count, today.goal)}/{today.goal}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="relative mt-auto border-t border-line pt-2 max-lg:flex max-lg:flex-col max-lg:items-center lg:pt-4 lg:short:pt-2">
            {siteAdmin && (
              // The whole site's console, apart from one's own library and settings (管理) above.
              <Link
                href="/admin"
                aria-label={`站点后台，管理整个站点 · ${siteAdmin.role}`}
                className="zl-press mb-1 flex items-center gap-3 rounded-xl border border-line-strong bg-surface p-2.5 shadow-[0_1px_2px_rgb(var(--shade)/0.04)] hover:border-pine/40 lg:mb-3 lg:px-3 lg:py-2"
              >
                <ServerCog className="size-[18px] shrink-0 text-pine" aria-hidden="true" />
                <span className="min-w-0 max-lg:hidden">
                  <span className="block text-sm font-medium text-ink">站点后台</span>
                  <span className="block truncate text-xs text-ink-3">管理整个站点 · {siteAdmin.role}</span>
                </span>
              </Link>
            )}
            <div className="flex items-center gap-1 max-lg:flex-col-reverse">
              <Link href="/me" data-spotlight aria-label={`我的：${user.displayName || user.email}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 transition-colors hover:bg-wash-2 lg:p-2">
                <Avatar user={user} />
                <span className="min-w-0 max-lg:hidden">
                  <span className="block truncate text-sm font-medium text-ink">{user.displayName || "我的题库"}</span>
                  <span className="block truncate text-xs text-ink-3">{user.email}</span>
                </span>
              </Link>
              <NotificationBell unread={unread} className="size-11 shrink-0 lg:size-10" />
            </div>
            <div className="mt-1 flex items-center gap-1 lg:short:mt-0">
              {/* On tablets it is at the end of 我的. */}
              <div className="min-w-0 flex-1 max-lg:hidden">
                <LogoutButton className="w-full" />
              </div>
              <Tooltip content="自定义侧边栏" describes={false} touch={false}>
                <button type="button" onClick={() => setCustomizing(true)} aria-label="自定义侧边栏" className="zl-press flex size-10 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-wash-2 hover:text-ink">
                  <SlidersHorizontal className="size-4" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          </div>
        </aside>

        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line/80 bg-paper/85 px-4 backdrop-blur-md md:hidden print:hidden">
          <Brand />
          <div className="flex items-center gap-1">
            {siteAdmin && (
              <Link
                href="/admin"
                aria-label="站点后台"
                className="zl-press flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 text-sm text-ink-2 hover:text-ink"
              >
                <ServerCog className="size-4 text-pine" aria-hidden="true" />
                后台
              </Link>
            )}
            <button type="button" onClick={openSearch} aria-label="全局搜索" data-tour="search-m" className="zl-press flex size-11 items-center justify-center rounded-full text-ink-2 hover:bg-wash-2">
              <Search className="size-5" aria-hidden="true" />
            </button>
            <NotificationBell unread={unread} className="size-11" />
            <Link href="/me" aria-label="我的" className="zl-press flex size-11 items-center justify-center rounded-full">
              <Avatar user={user} small />
            </Link>
          </div>
        </header>

        <main className="md:pl-19 lg:pl-60 print:pl-0">
          {/* The page grows with the screen (up to a limit) and is a size container: pages choose their
              columns from the room they actually get beside the sidebar (@3xl/page, @5xl/page, @7xl/page),
              not from the window. */}
          <div className="@container/page mx-auto w-full max-w-[92rem] px-4 pt-6 pb-28 sm:px-6 md:pt-8 md:pb-16 lg:px-10 lg:pt-12 min-[96rem]:px-14">
            {notice}
            <PageTransition>{children}</PageTransition>
          </div>
        </main>

        <SidebarCustomizer open={customizing} onClose={() => setCustomizing(false)} layout={layout} onChange={setLayout} />
        <TabBar today={today} />
        <ToolDock />
        <RewardLayer />
      </div>
    </UserProvider>
  );
}

