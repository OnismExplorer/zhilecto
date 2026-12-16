import { notFound } from "next/navigation";
import { z } from "zod";
import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { TaxonomyDetailView } from "./components/taxonomy-detail";
import { TaxonomyList } from "./components/taxonomy-list";
import { getTaxonomyDetail, listTags, listTopics, type TaxonomyKind } from "./service";

const COPY = {
  topic: {
    title: "专题",
    description: "按知识领域组织题目和知识点，每道题最多属于一个专题。可以设置颜色和说明；删除专题只解除分类，内容不会被删除。",
  },
  tag: {
    title: "标签",
    description: "跨专题的标记，一道题可以有多个标签。编辑题目或知识点时填写新标签会自动创建，之后可在这里设置颜色和说明、合并或删除。",
  },
} as const;

/** /manage/topics and /manage/tags. */
export async function TaxonomyListPage({ kind }: { kind: TaxonomyKind }) {
  const user = await requireUser();
  const items = await withUser(user.id, (tx) => (kind === "topic" ? listTopics(tx) : listTags(tx)));
  return (
    <div>
      <BackLink href="/manage">管理</BackLink>
      <PageHeader title={COPY[kind].title} description={COPY[kind].description} />
      <TaxonomyList kind={kind} items={items} />
    </div>
  );
}

/** /manage/topics/[id] and /manage/tags/[id]. */
export async function TaxonomyDetailPage({ kind, id }: { kind: TaxonomyKind; id: string }) {
  const user = await requireUser();
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const detail = await getTaxonomyDetail(tx, kind, id);
    return detail ? { detail, items: await (kind === "topic" ? listTopics(tx) : listTags(tx)) } : null;
  });
  if (!data) notFound();
  return <TaxonomyDetailView detail={data.detail} items={data.items} />;
}
