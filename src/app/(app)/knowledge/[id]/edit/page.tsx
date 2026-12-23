import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { KnowledgeForm } from "@/features/knowledge/components/knowledge-form";
import { knowledgeToFormValues } from "@/features/knowledge/form-values";
import { getKnowledge } from "@/features/knowledge/service";
import { listTags, listTopics } from "@/features/taxonomy/service";

export const metadata: Metadata = { title: "编辑知识点" };

export default async function EditKnowledgePage({ params }: PageProps<"/knowledge/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const k = await getKnowledge(tx, id);
    return k ? { k, topics: await listTopics(tx), tags: await listTags(tx) } : null;
  });
  if (!data) notFound();
  // In the trash: put it back first (the page says how).
  if (data.k.deletedAt) redirect(`/knowledge/${id}`);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="编辑知识点" description="编辑内容会先保存为本机草稿，点击保存后同步。" />
      <KnowledgeForm
        mode="edit"
        knowledgeId={data.k.id}
        version={data.k.version}
        initial={knowledgeToFormValues(data.k)}
        topics={data.topics.map((t) => t.name)}
        tags={data.tags.map((t) => t.name)}
      />
    </div>
  );
}
