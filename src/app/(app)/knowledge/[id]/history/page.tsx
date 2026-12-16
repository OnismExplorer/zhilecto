import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { getProfile } from "@/features/practice/service";
import { currentKnowledge, listRevisions } from "@/features/revisions/service";
import { knowledgeFields } from "@/features/revisions/fields";
import { HistoryView } from "@/features/revisions/components/history-view";

export const metadata: Metadata = { title: "历史版本" };

export default async function KnowledgeHistoryPage({ params, searchParams }: PageProps<"/knowledge/[id]/history">) {
  const user = await requireUser();
  const { id } = await params;
  const { rev } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const current = await currentKnowledge(tx, id);
    if (!current) return null;
    const [revisions, profile] = await Promise.all([listRevisions(tx, "knowledge", id), getProfile(tx, user.id)]);
    return { current, revisions, tz: profile.timezone };
  });
  if (!data) notFound();
  const { current, revisions, tz } = data;
  return (
    <HistoryView
      kind="knowledge"
      itemId={id}
      itemTitle={current.snapshot.title}
      back={`/knowledge/${id}`}
      current={{ version: current.version, updatedAt: current.updatedAt, fields: knowledgeFields(current.snapshot) }}
      entries={revisions.map((r) => ({ id: r.id, version: r.version, createdAt: r.createdAt, fields: knowledgeFields(r.snapshot) }))}
      selected={typeof rev === "string" ? rev : null}
      tz={tz}
    />
  );
}
