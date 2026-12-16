import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { mdToPlain } from "@/lib/plain-text";
import { getProfile } from "@/features/practice/service";
import { currentQuestion, listRevisions } from "@/features/revisions/service";
import { questionFields } from "@/features/revisions/fields";
import { HistoryView } from "@/features/revisions/components/history-view";

export const metadata: Metadata = { title: "历史版本" };

export default async function QuestionHistoryPage({ params, searchParams }: PageProps<"/questions/[id]/history">) {
  const user = await requireUser();
  const { id } = await params;
  const { rev } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const current = await currentQuestion(tx, id);
    if (!current) return null;
    const [revisions, profile] = await Promise.all([listRevisions(tx, "question", id), getProfile(tx, user.id)]);
    return { current, revisions, tz: profile.timezone };
  });
  if (!data) notFound();
  const { current, revisions, tz } = data;
  return (
    <HistoryView
      kind="question"
      itemId={id}
      itemTitle={current.snapshot.title || mdToPlain(current.snapshot.prompt).slice(0, 120)}
      back={`/questions/${id}`}
      current={{ version: current.version, updatedAt: current.updatedAt, fields: questionFields(current.snapshot) }}
      entries={revisions.map((r) => ({ id: r.id, version: r.version, createdAt: r.createdAt, fields: questionFields(r.snapshot) }))}
      selected={typeof rev === "string" ? rev : null}
      tz={tz}
    />
  );
}
