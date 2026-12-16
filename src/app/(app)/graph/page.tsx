import type { Metadata } from "next";
import { Network } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { KnowledgeGraph } from "@/features/graph/components/knowledge-graph";
import { loadGraph } from "@/features/graph/service";

export const metadata: Metadata = { title: "知识图谱" };

export default async function GraphPage() {
  const user = await requireUser();
  const data = await withUser(user.id, (tx) => loadGraph(tx));
  const empty = !data.nodes.some((n) => n.kind === "knowledge" || n.kind === "question");

  return (
    <div>
      <PageHeader
        title="知识图谱"
        description={<span className="hidden sm:inline">专题、知识点、标签与题目之间的关系。单击查看，双击展开，拖动、滚轮或双指缩放浏览。</span>}
      />
      {empty ? (
        <EmptyState
          icon={<Network className="size-5" />}
          title="图谱还是空的"
          actions={
            <Link href="/knowledge/new" className={buttonClass("primary")}>
              新建知识点
            </Link>
          }
        >
          录入知识点和题目，并在题目中关联知识点，它们之间的联系就会在这里展开。
        </EmptyState>
      ) : (
        <>
          <KnowledgeGraph data={data} />
          {data.truncated && <p className="mt-2 text-xs text-ink-3">内容较多，图谱只显示最近更新的 2000 个知识点与 3000 道题目。</p>}
        </>
      )}
    </div>
  );
}
