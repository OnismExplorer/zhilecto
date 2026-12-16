import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { ExamBuilder } from "@/features/exams/components/exam-builder";
import type { ExamConfig } from "@/features/exams/schemas";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { nestedTopics } from "@/lib/taxonomy";

export const metadata: Metadata = { title: "新建考试" };

export default async function NewExamPage({ searchParams }: PageProps<"/exams/new">) {
  const user = await requireUser();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const topic = z.uuid().safeParse(one(sp.topic));
  const knowledgeId = z.uuid().safeParse(one(sp.knowledge));
  const { topics, tags, knowledge, recent } = await withUser(user.id, async (tx) => {
    const [topics, tags, recent] = await Promise.all([
      listTopics(tx),
      listTags(tx),
      tx<{ id: string; title: string; config: ExamConfig }[]>`SELECT id, title, config FROM exams WHERE ${tx.owner()} ORDER BY started_at DESC LIMIT 8`,
    ]);
    const knowledge = knowledgeId.success
      ? await tx<{ id: string; title: string }[]>`SELECT id, title FROM knowledge_items WHERE ${tx.owner()} AND id = ${knowledgeId.data}`
      : [];
    return { topics, tags, knowledge, recent };
  });

  return (
    <div>
      <Link href="/exams" className="mb-6 inline-flex h-10 items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        考试
      </Link>
      <PageHeader title="新建考试" description="自由组合专题、知识点、标签与题型。选项顺序每次都会重新打乱。" />
      <ExamBuilder
        topics={nestedTopics(topics).map((t) => ({ id: t.id, name: t.label, count: t.questionCount, color: t.color }))}
        tags={tags.map((t) => ({ id: t.id, name: t.name, count: t.questionCount, color: t.color }))}
        recent={recent.map((r) => ({ id: r.id, title: r.title, config: r.config }))}
        initial={{
          topics: topic.success ? [topic.data] : [],
          knowledge: knowledge.map((k) => ({ id: k.id, label: k.title })),
          source: one(sp.wrong) === "1" ? "wrong" : one(sp.starred) === "1" ? "starred" : "all",
        }}
      />
    </div>
  );
}
