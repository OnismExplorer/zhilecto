import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { FocusHeader } from "@/components/shell/focus-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { getInterview } from "@/features/interview/service";
import { InterviewRunner } from "@/features/interview/components/interview-runner";
import { InterviewReview } from "@/features/interview/components/interview-review";

export const metadata: Metadata = { title: "模拟面试" };

export default async function InterviewPage({ params }: PageProps<"/interview/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const interview = await withUser(user.id, (tx) => getInterview(tx, id));
  if (!interview) notFound();
  return (
    <>
      <FocusHeader exitHref="/interview" exitLabel={interview.status === "active" ? "离开（可稍后继续）" : "返回"} title={interview.title} />
      <main className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
        {interview.status === "active" ? (
          <InterviewRunner interview={{ id: interview.id, mode: interview.mode, secondsPerQuestion: interview.secondsPerQuestion, aiFollowups: interview.aiFollowups, answers: interview.answers }} />
        ) : (
          <InterviewReview interview={{ id: interview.id, title: interview.title, answers: interview.answers }} />
        )}
      </main>
    </>
  );
}
