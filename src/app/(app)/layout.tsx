import { AppShell } from "@/components/shell/app-shell";
import { requireActiveUser } from "@/lib/auth/session";
import { withAdmin, withUser } from "@/lib/db";
import { consoleAccess } from "@/features/admin/actor";
import { localDateKey } from "@/lib/time";
import { parseSidebar } from "@/lib/sidebar";
import { MaintenanceBanner } from "@/features/system/components/maintenance-banner";
import { unreadCount } from "@/features/notifications/service";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireActiveUser();
  const { p, unread, today } = await withUser(user.id, async (tx) => {
    const [p] = await tx<{ avatarFrame: string; glassSkin: string; plantKind: string; toursSeen: string; sidebarLayout: string | null; timezone: string; dailyGoal: number }[]>`
      SELECT avatar_frame, glass_skin, plant_kind, tours_seen, sidebar_layout, timezone, daily_goal FROM profiles WHERE ${tx.owner()}`;
    // Today's study so far, for the 今日 tab (filled like a glass as the day's goal is reached).
    const day = localDateKey(tx.now, p?.timezone ?? "Asia/Shanghai");
    const [a] = await tx<{ count: number }[]>`SELECT count FROM activity_days WHERE ${tx.owner()} AND day = ${day}`;
    return { p, unread: await unreadCount(tx), today: { day, count: Number(a?.count ?? 0), goal: Number(p?.dailyGoal ?? 10) } };
  });
  // Any role in the site console (not only super admins) gets a visible way in.
  const access = await withAdmin((tx) => consoleAccess(tx, user.id));
  const siteAdmin = access ? { role: access.superAdmin ? "超级管理员" : access.roles.join("、") } : null;
  return (
    <AppShell
      notice={<MaintenanceBanner userId={user.id} className="mb-5" />}
      siteAdmin={siteAdmin} user={{ id: user.id, email: user.email, displayName: user.displayName, avatarUrl: user.avatarUrl, avatarFrame: p?.avatarFrame ?? "", glassSkin: p?.glassSkin ?? "", plantKind: p?.plantKind ?? "", toursSeen: p?.toursSeen ?? "" }} unread={unread} today={today} sidebar={parseSidebar(p?.sidebarLayout)}>
      {children}
    </AppShell>
  );
}
