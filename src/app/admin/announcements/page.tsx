import type { Metadata } from "next";
import { Megaphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/lib/time";
import { requireAdminPage } from "@/features/admin/guard";
import { listAnnouncements } from "@/features/announcements/service";
import { AnnouncementEditor, AnnouncementLive, DeleteAnnouncement } from "@/features/announcements/components/announcement-editor";

export const metadata: Metadata = { title: "公告" };

const TONE_LABEL = { info: "通知", success: "好消息", warning: "提醒" } as const;

export default async function AdminAnnouncementsPage() {
  const admin = await requireAdminPage("announcements.manage");
  const list = await listAnnouncements(admin.id);
  const now = new Date();
  const tz = "Asia/Shanghai";
  return (
    <div className="space-y-6">
      <PageHeader title="公告" description="在所有人「今日」页顶部显示的站点消息，比如维护时间、新功能。" actions={<AnnouncementEditor />} />
      {list.length ? (
        <ul className="space-y-3">
          {list.map((a) => {
            const state = a.startsAt > now ? { label: "未开始", tone: "outline" as const } : a.endsAt && a.endsAt <= now ? { label: "已结束", tone: "neutral" as const } : { label: "显示中", tone: "pine" as const };
            return (
              <li key={a.id} className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{a.title}</span>
                      <Badge tone={state.tone}>{state.label}</Badge>
                      <Badge tone="outline">{TONE_LABEL[a.tone]}</Badge>
                      {!a.dismissible && <Badge tone="warning">不可关闭</Badge>}
                    </div>
                    {a.body && <p className="mt-1.5 text-sm whitespace-pre-line text-ink-2">{a.body}</p>}
                    <p className="mt-2 text-xs text-ink-3">
                      {formatDateTime(a.startsAt, tz)} 起{a.endsAt ? `，至 ${formatDateTime(a.endsAt, tz)}` : "，不限结束时间"} · {a.dismissible ? `${a.dismissed} 人已关闭` : "不可关闭"} · {a.createdBy ?? "已删除的管理员"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <AnnouncementLive id={a.id} title={a.title} live={state.label !== "已结束"} />
                    <AnnouncementEditor
                      initial={{ id: a.id, title: a.title, body: a.body, tone: a.tone, dismissible: a.dismissible, startsAt: a.startsAt.toISOString(), endsAt: a.endsAt ? a.endsAt.toISOString() : null }}
                    />
                    <DeleteAnnouncement id={a.id} title={a.title} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={<Megaphone className="size-5" />} title="还没有公告">
          发布的公告会显示在所有人「今日」页的顶部。
        </EmptyState>
      )}
    </div>
  );
}
