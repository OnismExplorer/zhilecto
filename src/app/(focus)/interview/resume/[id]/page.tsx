import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { FocusHeader } from "@/components/shell/focus-header";
import { TalkReportView } from "@/features/resume/components/talk-report";
import { TalkRunner } from "@/features/resume/components/talk-runner";
import { getTalk, talkDraft } from "@/features/resume/service";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "简历深挖" };

export default async function ResumeTalkPage({ params }: PageProps<"/interview/resume/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const talk = await getTalk(tx, id);
    return talk && { talk, draft: await talkDraft(tx, talk) };
  });
  if (!data) notFound();
  const { talk, draft } = data;
  return (
    <>
      <FocusHeader exitHref="/interview/resume" exitLabel={talk.status === "active" ? "离开（可稍后继续）" : "返回"} title={talk.title} />
      <main className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
        {talk.status === "active" ? (
          <TalkRunner id={talk.id} depth={talk.depth} turns={talk.turns} />
        ) : (
          <TalkReportView talk={{ id: talk.id, title: talk.title, turns: talk.turns, report: talk.report }} draft={draft} />
        )}
      </main>
    </>
  );
}
