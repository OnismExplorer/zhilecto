import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { z } from "zod";
import { QuestionForm } from "@/features/questions/components/question-form";
import { EMPTY_QUESTION } from "@/features/questions/form-values";
import { getKnowledge } from "@/features/knowledge/service";
import { listTags, listTopics } from "@/features/taxonomy/service";

export const metadata: Metadata = { title: "新增题目" };

export default async function NewQuestionPage({ searchParams }: PageProps<"/questions/new">) {
  const user = await requireUser();
  const sp = await searchParams;
  const knowledgeId = z.uuid().safeParse(sp.knowledge).data;
  // Prefilled from 随手收题 (/capture).
  const prompt = z.string().max(5000).safeParse(sp.prompt).data ?? "";
  const source = z.url({ protocol: /^https?$/ }).max(2000).safeParse(sp.source).data ?? "";
  const { topics, tags, knowledge } = await withUser(user.id, async (tx) => ({
    topics: await listTopics(tx),
    tags: await listTags(tx),
    knowledge: knowledgeId ? await getKnowledge(tx, knowledgeId) : null,
  }));
  const initial = {
    ...EMPTY_QUESTION,
    prompt,
    sourceUrl: source,
    sourceNote: prompt || source ? "随手收题" : "",
    topic: knowledge?.topicName ?? "",
    knowledge: knowledge ? [{ id: knowledge.id, label: knowledge.title }] : [],
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="新增题目" description="题干与完整答案为必填，其他内容可以之后补充。" />
      <QuestionForm mode="create" initial={initial} topics={topics.map((t) => t.name)} tags={tags.map((t) => t.name)} />
    </div>
  );
}
