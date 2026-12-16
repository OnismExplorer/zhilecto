import type { Metadata } from "next";
import { z } from "zod";
import { Bell } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { listNotifications, unreadCount } from "@/features/notifications/service";
import { NotificationList } from "@/features/notifications/components/notification-list";

export const metadata: Metadata = { title: "通知" };

const SIZE = 20;

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const user = await requireUser();
  const page = z.coerce.number().int().min(1).max(1000).catch(1).parse((await searchParams).page);
  const { list, unread } = await withUser(user.id, async (tx) => ({ list: await listNotifications(tx, { page, size: SIZE }), unread: await unreadCount(tx) }));
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="通知" description={unread ? `${unread} 条未读` : "投稿审核结果、AI 模型申请、解锁的成就等，都会通知你。"} />
      {list.rows.length ? (
        <NotificationList
          unread={unread}
          items={list.rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, href: n.href, read: Boolean(n.readAt), createdAt: new Date(n.createdAt).toISOString() }))}
        />
      ) : (
        <EmptyState icon={<Bell className="size-5" />} title="还没有通知">
          有新消息时，导航上的铃铛会显示未读数。
        </EmptyState>
      )}
      <Pagination page={page} total={list.total} pageSize={SIZE} pageSizeOptions={[]} link={{ path: "/notifications", params: {} }} className="mt-4" />
    </div>
  );
}
