import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { KnowledgeForm } from "@/features/knowledge/components/knowledge-form";
import { EMPTY_KNOWLEDGE } from "@/features/knowledge/form-values";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { z } from "zod";

export const metadata: Metadata = { title: "新增知识点" };

export default async function NewKnowledgePage({ searchParams }: PageProps<"/knowledge/new">) {
  const user = await requireUser();
  // Prefilled from 随手收题 (/capture).
  const sp = await searchParams;
  const title = z.string().max(200).safeParse(sp.title).data ?? "";
  const body = z.string().max(20000).safeParse(sp.body).data ?? "";
  const source = z.url({ protocol: /^https?$/ }).max(2000).safeParse(sp.source).data ?? "";
  const { topics, tags } = await withUser(user.id, async (tx) => ({ topics: await listTopics(tx), tags: await listTags(tx) }));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="新增知识点" description="标题 → 一句话总结 → 正文 → 关联题目。" />
      <KnowledgeForm mode="create" initial={{ ...EMPTY_KNOWLEDGE, title, bodyMd: body, sourceUrl: source, sourceNote: title || body || source ? "随手收题" : "" }} topics={topics.map((t) => t.name)} tags={tags.map((t) => t.name)} />
    </div>
  );
}
