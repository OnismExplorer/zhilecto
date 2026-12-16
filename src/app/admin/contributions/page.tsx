import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { withAdmin } from "@/lib/db";
import { requireAdminPage } from "@/features/admin/guard";
import { listPending } from "@/features/contributions/service";
import { ReviewQueue } from "@/features/contributions/components/review-queue";

export const metadata: Metadata = { title: "投稿审核" };

export default async function AdminContributionsPage() {
  await requireAdminPage("contributions.review");
  const items = await withAdmin((tx) => listPending(tx));
  return (
    <div className="max-w-3xl">
      <PageHeader title="投稿审核" description="用户投稿到官方题库的题目。收录后进入题库（已加入的用户自动同步）并为投稿人发放积分；退回时写一句原因。投稿人会收到通知。" />
      {items.length ? (
        <ReviewQueue items={items.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }))} />
      ) : (
        <EmptyState icon={<Inbox className="size-5" />} title="没有待审核的投稿">
          新的投稿会出现在这里。
        </EmptyState>
      )}
    </div>
  );
}
