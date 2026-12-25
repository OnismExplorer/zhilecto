import type { Metadata } from "next";
import { ExternalLink, FileUser } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Meter } from "@/components/content/rating-bar";
import { BackLink } from "@/components/ui/back-link";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { localDateKey, zonedTime } from "@/lib/time";
import { aiEnabled } from "@/features/ai/client";
import { JobActions, JobPlanPicker, JobRounds, UnlinkPlanButton } from "@/features/jobs/components/job-detail";
import { RoundRetroCard } from "@/features/jobs/components/round-retro";
import { getJob, liveQuestions, roundsToReview } from "@/features/jobs/service";
import { nextRound } from "@/features/jobs/stages";
import { getPlan, listPlans, planProgress } from "@/features/plans/service";
import { getProfile } from "@/features/practice/service";

export const metadata: Metadata = { title: "求职进度" };

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const ai = await aiEnabled(user.id);
  const data = await withUser(user.id, async (tx) => {
    const job = await getJob(tx, id);
    if (!job) return null;
    const tz = (await getProfile(tx, user.id)).timezone;
    const live = await liveQuestions(tx, job.rounds.flatMap((r) => r.questionIds));
    const plan = job.planId ? await getPlan(tx, job.planId) : null;
    return {
      job: { ...job, rounds: job.rounds.map((r) => ({ ...r, questionIds: r.questionIds.filter((q) => live.has(q)) })) },
      tz,
      now: tx.now,
      reviews: (await roundsToReview(tx, tz)).filter((r) => r.jobId === job.id),
      plan: plan && (await planProgress(tx, plan, tz)),
      plans: plan ? [] : await listPlans(tx, "active"),
    };
  });
  if (!data) notFound();
  const { job, tz, now, plan } = data;
  const clock = Object.fromEntries(
    job.rounds.filter((r) => r.startsAt).map((r) => {
      const { hour, minute } = zonedTime(r.startsAt!, tz);
      return [r.id, `${localDateKey(r.startsAt!, tz)}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`];
    }),
  );
  const next = nextRound(job, now);
  const facts = [job.appliedOn && `${job.appliedOn} 投递`, job.place, job.salary].filter(Boolean).join(" · ");
  return (
    <div>
      <BackLink href="/jobs">求职进度</BackLink>
      <PageHeader eyebrow={job.role || undefined} title={job.company} description={facts || undefined} actions={<JobActions job={job} />} />
      <div className="grid items-start gap-x-8 gap-y-8 @4xl/page:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-8">
          {data.reviews.map((r) => (
            <RoundRetroCard key={r.roundId} round={r} />
          ))}
          <JobRounds job={job} now={now.toISOString()} tz={tz} clock={clock} />
          {job.notes && (
            <section>
              <h2 className="mb-3 font-semibold">备注</h2>
              <p className="rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-2">{job.notes}</p>
            </section>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          <section className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="mb-3 font-semibold">学习计划</h2>
            {plan ? (
              <div className="space-y-3">
                <Link href={`/plans/${plan.id}`} className="block truncate font-medium hover:text-pine">
                  {plan.name}
                </Link>
                <div>
                  <p className="mb-1 flex justify-between text-sm text-ink-3">
                    <span>
                      已复习过 {plan.reviewed} / {plan.questions} 道
                    </span>
                    {plan.due > 0 && <span className="text-hard">{plan.due} 道到期</span>}
                  </p>
                  <Meter value={plan.reviewed} max={plan.questions} label="覆盖进度" />
                </div>
                <UnlinkPlanButton jobId={job.id} />
              </div>
            ) : (
              <JobPlanPicker job={job} aiEnabled={ai} plans={data.plans.map((p) => ({ id: p.id, name: p.name }))} nextDate={next ? localDateKey(next.startsAt!, tz) : ""} />
            )}
          </section>
          {ai && (
            <section className="rounded-2xl border border-line bg-surface p-5">
              <h2 className="mb-2 font-semibold">简历深挖</h2>
              <p className="mb-4 text-sm text-ink-3">AI 面试官按这个岗位的要求，追问你简历里的项目。</p>
              <Link href={`/interview/resume?job=${job.id}`} className={buttonClass("secondary")}>
                <FileUser className="size-4" aria-hidden="true" />
                模拟一场
              </Link>
            </section>
          )}
          {(job.jd || job.link) && (
            <section className="rounded-2xl border border-line bg-surface p-5">
              <h2 className="mb-3 font-semibold">岗位描述</h2>
              {job.link && (
                <a href={job.link} target="_blank" rel="noreferrer" className="mb-3 inline-flex max-w-full items-center gap-1.5 text-sm text-pine underline underline-offset-2">
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                  打开招聘页面
                </a>
              )}
              {job.jd.length > 400 ? (
                <Disclosure summary="查看全文">
                  <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-2">{job.jd}</p>
                </Disclosure>
              ) : (
                job.jd && <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-2">{job.jd}</p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
