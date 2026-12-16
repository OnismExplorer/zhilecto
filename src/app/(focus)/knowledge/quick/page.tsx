import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { FocusHeader } from "@/components/shell/focus-header";
import { quickReviewItems } from "@/features/knowledge/review-service";
import { QuickReview } from "@/features/knowledge/components/quick-review";

export const metadata: Metadata = { title: "3 分钟速览" };

export default async function QuickReviewPage() {
  const user = await requireUser();
  const items = await withUser(user.id, (tx) => quickReviewItems(tx));
  return (
    <>
      <FocusHeader exitHref="/knowledge" title="3 分钟速览" />
      <main className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
        <QuickReview items={items} />
      </main>
    </>
  );
}
