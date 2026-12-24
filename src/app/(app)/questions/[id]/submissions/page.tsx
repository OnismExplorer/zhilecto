import type { Metadata } from "next";
import { CodeXml } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BackLink } from "@/components/ui/back-link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { mdToPlain } from "@/lib/plain-text";
import { formatDateTime } from "@/lib/time";
import { questionSubmissions, submissionCounts } from "@/features/insights/coding-service";
import { SubmissionHistory } from "@/features/practice/components/submission-history";
import { getProfile } from "@/features/practice/service";
import { getQuestion } from "@/features/questions/service";

export const metadata: Metadata = { title: "提交记录" };

/** Submissions shown at most, with their code. */
const LIMIT = 50;

export default async function QuestionSubmissionsPage({ params }: PageProps<"/questions/[id]/submissions">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const q = await getQuestion(tx, id);
    if (!q || q.type !== "coding") return null;
    const [submissions, counts, profile] = await Promise.all([questionSubmissions(tx, id, LIMIT), submissionCounts(tx, id), getProfile(tx, user.id)]);
    return { q, submissions, counts, tz: profile.timezone };
  });
  if (!data) notFound();
  const { q, submissions, counts, tz } = data;
  return (
    <div className="mx-auto max-w-4xl">
      <BackLink href={`/questions/${id}`}>{q.title?.trim() || mdToPlain(q.prompt, 40)}</BackLink>
      <PageHeader title="提交记录" description={counts.total ? `练习中提交 ${counts.total} 次，通过 ${counts.accepted} 次${counts.total > LIMIT ? `；显示最近 ${LIMIT} 次` : ""}。` : undefined} />
      {submissions.length ? (
        <SubmissionHistory title="全部练习" submissions={submissions} when={Object.fromEntries(submissions.map((s) => [s.id, formatDateTime(s.createdAt, tz)]))} />
      ) : (
        <EmptyState icon={<CodeXml className="size-5" />} title="还没有提交过这道题">
          在练习中提交后，每次的代码和结果都会保留在这里。<Link href="/insights/coding" className="text-pine hover:underline">查看编程题统计</Link>
        </EmptyState>
      )}
    </div>
  );
}
