import { AppShell } from "@/components/shell/app-shell";
import { requireActiveUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { unreadCount } from "@/features/notifications/service";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireActiveUser();
  const { p, unread, today } = await withUser(user.id, async (tx) => {
    const [p] = await tx<{ avatarFrame: string; glassSkin: string; plantKind: string; toursSeen: string; timezone: string; dailyGoal: number }[]>`
      SELECT avatar_frame, glass_skin, plant_kind, tours_seen, timezone, daily_goal FROM profiles WHERE ${tx.owner()}`;
    // Today's study so far, for the 今日 tab (filled like a glass as the day's goal is reached).
    const day = localDateKey(tx.now, p?.timezone ?? "Asia/Shanghai");
    const [a] = await tx<{ count: number }[]>`SELECT count FROM activity_days WHERE ${tx.owner()} AND day = ${day}`;
    return { p, unread: await unreadCount(tx), today: { day, count: Number(a?.count ?? 0), goal: Number(p?.dailyGoal ?? 10) } };
  });
  return (
    <AppShell user={{ id: user.id, email: user.email, displayName: user.displayName, avatarUrl: user.avatarUrl, avatarFrame: p?.avatarFrame ?? "", glassSkin: p?.glassSkin ?? "", plantKind: p?.plantKind ?? "", toursSeen: p?.toursSeen ?? "" }} unread={unread} today={today}>
      {children}
    </AppShell>
  );
}
