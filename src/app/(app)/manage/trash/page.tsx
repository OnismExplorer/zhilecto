import type { Metadata } from "next";
import { Trash2 } from "lucide-react";
import { BackLink } from "@/components/ui/back-link";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { EmptyTrashButton, TrashList } from "@/features/trash/components/trash-list";
import { listTrash, trashCounts } from "@/features/trash/service";
import { formatAgo } from "@/lib/ago";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { TRASH_DAYS, TRASH_NOUN, trashDaysLeft, type TrashKind } from "@/lib/trash";

export const metadata: Metadata = { title: "回收站" };

const SIZE = 20;

export default async function TrashPage({ searchParams }: PageProps<"/manage/trash">) {
  const user = await requireUser();
  const sp = await searchParams;
  const kind: TrashKind = sp.kind === "knowledge" ? "knowledge" : "question";
  const asked = Math.max(1, Math.min(10_000, Math.trunc(Number(sp.page)) || 1));
  const { counts, rows, page, now } = await withUser(user.id, async (tx) => {
    const counts = await trashCounts(tx);
    // Restoring the last item of the last page leaves the page before it.
    const page = Math.min(asked, Math.max(1, Math.ceil(counts[kind] / SIZE)));
    return { counts, page, rows: await listTrash(tx, kind, page, SIZE), now: tx.now };
  });
  const total = counts.question + counts.knowledge;
  return (
    <div>
      <BackLink href="/manage">管理</BackLink>
      <PageHeader
        title="回收站"
        description={`删除的题目和知识点保留 ${TRASH_DAYS} 天，恢复后复习进度、笔记和关联都和原来一样；到期自动彻底删除。`}
        actions={total > 0 ? <EmptyTrashButton total={total} /> : undefined}
      />
      <NavTabs
        aria-label="回收站内容"
        className="mb-5"
        tabs={[
          { href: "/manage/trash", label: "题目", active: kind === "question", count: counts.question },
          { href: "/manage/trash?kind=knowledge", label: "知识点", active: kind === "knowledge", count: counts.knowledge },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState icon={<Trash2 className="size-5" />} title={`没有删除的${TRASH_NOUN[kind].name}`}>
          在{kind === "question" ? "题库" : "知识库"}里删除的内容会先放到这里。
        </EmptyState>
      ) : (
        <TrashList
          key={kind}
          kind={kind}
          rows={rows.map((r) => ({ id: r.id, title: r.title, topicName: r.topicName, deletedLabel: formatAgo(r.deletedAt, now), daysLeft: trashDaysLeft(r.deletedAt, now) }))}
        />
      )}
      <Pagination className="mt-8" page={page} total={counts[kind]} pageSize={SIZE} pageSizeOptions={[]} link={{ path: "/manage/trash", params: kind === "knowledge" ? { kind } : {} }} />
    </div>
  );
}
