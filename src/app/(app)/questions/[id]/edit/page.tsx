import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { QuestionForm } from "@/features/questions/components/question-form";
import { questionToFormValues } from "@/features/questions/form-values";
import { getEditableQuestion } from "@/features/questions/service";
import { listTags, listTopics } from "@/features/taxonomy/service";

export const metadata: Metadata = { title: "编辑题目" };

export default async function EditQuestionPage({ params }: PageProps<"/questions/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const q = await getEditableQuestion(tx, id);
    if (!q) return null;
    return { q, topics: await listTopics(tx), tags: await listTags(tx) };
  });
  if (!data) notFound();
  // In the trash: put it back first (the page says how).
  if (data.q.deletedAt) redirect(`/questions/${id}`);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="编辑题目" description="编辑会自动保存为本机草稿，点击保存后才会同步。修改答案不会自动重置复习进度。" />
      <QuestionForm
        mode="edit"
        questionId={data.q.id}
        version={data.q.version}
        initial={questionToFormValues(data.q)}
        topics={data.topics.map((t) => t.name)}
        tags={data.tags.map((t) => t.name)}
      />
    </div>
  );
}
