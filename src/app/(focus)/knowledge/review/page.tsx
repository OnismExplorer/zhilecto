import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { FocusHeader } from "@/components/shell/focus-header";
import { knowledgeQueue } from "@/features/knowledge/review-service";
import { CardReview } from "@/features/knowledge/components/card-review";
import { getProfile } from "@/features/practice/service";

export const metadata: Metadata = { title: "知识卡片" };

export default async function KnowledgeReviewPage({ searchParams }: PageProps<"/knowledge/review">) {
  const user = await requireUser();
  const { topic } = await searchParams;
  const topicId = typeof topic === "string" && /^[0-9a-f-]{36}$/.test(topic) ? topic : undefined;
  const { cards, timezone } = await withUser(user.id, async (tx) => ({
    cards: await knowledgeQueue(tx, { topic: topicId }),
    timezone: (await getProfile(tx, user.id)).timezone,
  }));
  return (
    <>
      <FocusHeader exitHref="/knowledge" title="知识卡片" />
      <main className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
        <CardReview cards={cards.map((c) => ({ ...c, dueAt: c.dueAt?.toISOString() ?? null }))} timezone={timezone} />
      </main>
    </>
  );
}
