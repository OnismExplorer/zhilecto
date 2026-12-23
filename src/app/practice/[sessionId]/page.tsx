import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { LiveRefresh, OfflineBanner } from "@/components/shell/connectivity";
import { UserProvider } from "@/components/shell/user-context";
import { RewardLayer } from "@/features/rewards/components/reward-layer";
import { MaintenanceBanner } from "@/features/system/components/maintenance-banner";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { getProfile, openSessionView } from "@/features/practice/service";
import { PracticeRunner } from "@/features/practice/components/practice-runner";
import { aiEnabled } from "@/features/ai/client";
import { serverJudgeLanguages } from "@/features/questions/coding-judge";

export const metadata: Metadata = { title: "练习" };

export default async function PracticePage({ params }: PageProps<"/practice/[sessionId]">) {
  const user = await requireUser();
  const { sessionId } = await params;
  if (!z.uuid().safeParse(sessionId).success) notFound();
  // Coding answers are judged by the judge service when one is configured, otherwise in the browser.
  const judgeLanguages = serverJudgeLanguages();
  const data = await withUser(user.id, async (tx) => {
    const session = await openSessionView(tx, sessionId);
    const profile = await getProfile(tx, user.id);
    const [p] = await tx<{ toursSeen: string }[]>`SELECT tours_seen FROM profiles WHERE ${tx.owner()}`;
    return session ? { session, timezone: profile.timezone, toursSeen: p?.toursSeen ?? "" } : null;
  });
  if (!data) notFound();
  return (
    <UserProvider user={{ ...user, toursSeen: data.toursSeen }}>
      <OfflineBanner />
      <LiveRefresh siteOnly />
      <RewardLayer />
      <MaintenanceBanner userId={user.id} className="mx-3 mb-2 translate-y-2 sm:mx-auto sm:max-w-3xl" />
      <PracticeRunner
        key={data.session.id}
        session={data.session}
        timezone={data.timezone}
        aiEnabled={await aiEnabled(user.id)}
        judge={judgeLanguages.length ? { mode: "server", languages: judgeLanguages } : { mode: "browser" }}
      />
    </UserProvider>
  );
}
