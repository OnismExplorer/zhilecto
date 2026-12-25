import type { Metadata } from "next";
import { ArrowRight, CalendarClock } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { AddJobButton, JobBoard } from "@/features/jobs/components/job-board";
import { RoundRetroCards } from "@/features/jobs/components/round-retro";
import { listJobs, roundsToReview, upcomingRounds } from "@/features/jobs/service";
import { jobStats, MODE_LABEL, roundWhen } from "@/features/jobs/stages";
import { getProfile } from "@/features/practice/service";

export const metadata: Metadata = { title: "求职进度" };

export default async function JobsPage() {
  const user = await requireUser();
  const { jobs, soon, reviews, tz, now } = await withUser(user.id, async (tx) => {
    const tz = (await getProfile(tx, user.id)).timezone;
    return { jobs: await listJobs(tx), soon: await upcomingRounds(tx, 30), reviews: await roundsToReview(tx, tz), tz, now: tx.now };
  });
  const stats = jobStats(jobs);
  return (
    <div>
      <PageHeader title="求职进度" description="投了哪些公司、到了哪一轮、什么时候面试，都在这里。" actions={jobs.length > 0 && <AddJobButton companies={[...new Set(jobs.map((j) => j.company))]} />} />
      <RoundRetroCards rounds={reviews} />
      {jobs.length > 0 && (
        <div className="mb-6 grid items-start gap-3 @3xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-line bg-line">
            {[
              ["已投递", stats.applied],
              ["进入面试", stats.interviewed],
              ["拿到 Offer", stats.offers],
            ].map(([label, n]) => (
              <div key={label} className="bg-surface px-4 py-4 sm:px-5">
                <dt className="truncate text-xs text-ink-3 sm:text-meta">{label}</dt>
                <dd className="font-display tabular mt-1 text-3xl font-medium">{n}</dd>
              </div>
            ))}
          </dl>
          {soon.length > 0 && (
            <section aria-label="接下来的面试" className="rounded-2xl border border-pine/25 bg-[color-mix(in_oklab,var(--pine)_6%,var(--surface))] py-2">
              <ul>
                {soon.slice(0, 3).map((r) => (
                  <li key={r.id}>
                    <Link href={`/jobs/${r.jobId}`} className="group flex min-h-11 items-center gap-3 px-4 py-1.5 text-sm">
                      <CalendarClock className="size-4 shrink-0 text-pine" aria-hidden="true" />
                      <span className="shrink-0 font-medium text-pine">{roundWhen(r.startsAt!, now, tz)}</span>
                      <span className="min-w-0 flex-1 truncate group-hover:text-pine">
                        {r.company} {r.name}
                        <span className="text-ink-3"> · {MODE_LABEL[r.mode]}</span>
                      </span>
                      <ArrowRight className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
              {soon.length > 3 && <p className="px-4 pt-1 pb-1.5 text-xs text-ink-3">30 天内还有 {soon.length - 3} 场</p>}
            </section>
          )}
        </div>
      )}
      <JobBoard jobs={jobs} now={now.toISOString()} today={localDateKey(now, tz)} tz={tz} />
    </div>
  );
}
