import type { Metadata } from "next";
import { Send } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { listMyContributions } from "@/features/contributions/service";
import { ContributionList } from "@/features/contributions/components/contribution-list";
import { POINTS } from "@/features/points/catalog";

export const metadata: Metadata = { title: "我的投稿" };

export default async function ContributionsPage() {
  const user = await requireUser();
  const items = await withUser(user.id, (tx) => listMyContributions(tx));
  return (
    <div>
      <PageHeader
        title="我的投稿"
        description={`在自己的题目页点「投稿到官方题库」。管理员审核通过后，题目会进入官方题库并注明由你贡献，你会获得 ${POINTS.contribution} 积分（第一次被收录再加 ${POINTS.firstContribution}）。`}
      />
      {items.length ? (
        <ContributionList items={items.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }))} />
      ) : (
        <EmptyState icon={<Send className="size-5" />} title="还没有投稿">
          打开一道自己整理的好题，点「投稿到官方题库」。
        </EmptyState>
      )}
    </div>
  );
}
