import type { Metadata } from "next";
import { FocusHeader } from "@/components/shell/focus-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { RATINGS, applyRating, type Rating } from "@/lib/review/scheduler";
import { getProfile } from "@/features/practice/service";
import { loadSchedulerConfig } from "@/features/review/service";
import { SamplePractice } from "@/features/onboarding/components/sample-practice";

export const metadata: Metadata = { title: "试练示例题" };

/** 试练 1 道示例题: the practice loop on a built-in question; nothing is written. */
export default async function TryPage() {
  const user = await requireUser();
  const { timezone, previews } = await withUser(user.id, async (tx) => {
    const [profile, config] = await Promise.all([getProfile(tx, user.id), loadSchedulerConfig(tx)]);
    // The intervals a new question of one's own would get, under one's own schedule settings.
    const previews = Object.fromEntries(RATINGS.map((r) => [r, applyRating(null, r, tx.now, config).intervalSeconds])) as Record<Rating, number>;
    return { timezone: profile.timezone, previews };
  });
  return (
    <>
      <FocusHeader exitHref="/today" title="试练 1 道示例题" />
      <main className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
        <SamplePractice previews={previews} timezone={timezone} />
      </main>
    </>
  );
}
