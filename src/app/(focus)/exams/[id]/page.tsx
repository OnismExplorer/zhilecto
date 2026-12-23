import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { writesClosed } from "@/lib/maintenance";
import { aiEnabled } from "@/features/ai/client";
import { ExamResult } from "@/features/exams/components/exam-result";
import { ExamRunner } from "@/features/exams/components/exam-runner";
import { getExamView } from "@/features/exams/service";
import { getProfile } from "@/features/practice/service";
import { serverJudgeLanguages } from "@/features/questions/coding-judge";
import { challengeOfExam } from "@/features/challenges/service";

export const metadata: Metadata = { title: "考试" };

export default async function ExamPage({ params }: PageProps<"/exams/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  // Loading an expired exam submits it on the server first.
  const closed = await writesClosed(user.id);
  const data = await withUser(user.id, async (tx) => {
    const exam = await getExamView(tx, user.id, id, closed?.since);
    const profile = await getProfile(tx, user.id);
    return exam ? { exam, timezone: profile.timezone, challenge: exam.status === "submitted" ? await challengeOfExam(tx, id) : null } : null;
  });
  if (!data) notFound();
  const { exam } = data;
  if (exam.status === "active") {
    const languages = serverJudgeLanguages();
    return <ExamRunner key={exam.id} exam={exam} judge={languages.length ? { mode: "server", languages } : { mode: "browser" }} />;
  }
  const challengeHref = data.challenge ? (data.challenge.track ? `/challenge?track=${encodeURIComponent(data.challenge.track)}` : "/challenge") : undefined;
  return <ExamResult key={exam.id} exam={exam} timezone={data.timezone} aiEnabled={await aiEnabled(user.id)} challengeHref={challengeHref} />;
}
