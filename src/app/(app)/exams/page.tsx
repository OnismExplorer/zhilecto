import type { Metadata } from "next";
import { clsx } from "clsx";
import { ArrowRight, ClipboardCheck, Clock, Plus } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { describeDuration } from "@/lib/duration";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { getProfile } from "@/features/practice/service";
import { DeleteExamButton } from "@/features/exams/components/delete-exam-button";
import { listExams } from "@/features/exams/service";

export const metadata: Metadata = { title: "考试" };

export default async function ExamsPage() {
  const user = await requireUser();
  const { exams, tz, now } = await withUser(user.id, async (tx) => {
    const [exams, profile] = await Promise.all([listExams(tx), getProfile(tx, user.id)]);
    return { exams, tz: profile.timezone, now: tx.now };
  });
  const active = exams.filter((e) => e.status === "active" && (!e.deadlineAt || e.deadlineAt > now));
  const done = exams.filter((e) => !active.includes(e));

  return (
    <div>
      <PageHeader
        title="考试"
        description="限时作答，交卷后统一出成绩与复盘；答错的题会进入错题本。"
        actions={
          <Link href="/exams/new" className={buttonClass("primary")}>
            <Plus className="size-4" aria-hidden="true" />
            新建考试
          </Link>
        }
      />
      {active.map((e) => (
        <section key={e.id} className="mb-4 flex flex-col gap-4 rounded-card border border-line bg-surface bg-[radial-gradient(60%_160%_at_0%_50%,color-mix(in_oklab,var(--jade)_14%,transparent),transparent_70%),radial-gradient(36%_130%_at_100%_0%,color-mix(in_oklab,var(--sun)_11%,transparent),transparent_70%)] p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] sm:flex-row sm:items-center sm:p-6">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-[color-mix(in_oklab,var(--pine)_86%,white)] to-pine text-on-pine shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_4px_12px_-6px_color-mix(in_oklab,var(--pine)_70%,transparent)]">
            <ClipboardCheck className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold">{e.title}</h2>
            <p className="mt-0.5 text-sm text-ink-2">
              进行中 · 已答 {e.answered} / {e.total} 道
              {e.deadlineAt && ` · 剩余约 ${Math.max(1, Math.ceil((e.deadlineAt.getTime() - now.getTime()) / 60000))} 分钟`}
            </p>
          </div>
          <Link href={`/exams/${e.id}`} className={buttonClass("primary")}>
            继续作答
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>
      ))}

      {exams.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="size-5" />}
          title="还没有考试记录"
          actions={
            <Link href="/exams/new" className={buttonClass("primary")}>
              新建考试
            </Link>
          }
        >
          选一个专题或知识点，混合选择、填空、问答等题型，限时检验一下掌握程度。
        </EmptyState>
      ) : (
        done.length > 0 && (
          <ul data-glide-list className="zl-tiles mt-6 rounded-2xl border border-line bg-surface shadow-soft @5xl/page:grid-cols-2">
            {done.map((e) => {
              const pct = e.scored && !(e.judging && !e.judging.stopped) ? Math.round((e.scoreSum / e.scored) * 100) : null;
              const pendingRatings = e.total - e.scored;
              return (
                <li key={e.id} className="flex items-center gap-2 pr-2">
                  <Link href={`/exams/${e.id}`} className="group flex min-w-0 flex-1 items-center gap-4 px-4 py-4 sm:px-5">
                    <span
                      className={clsx(
                        "tabular flex size-12 shrink-0 items-center justify-center rounded-2xl text-lead font-semibold",
                        pct === null ? "bg-paper-2 text-ink-3" : pct >= 85 ? "bg-good-soft text-good" : pct >= 60 ? "bg-hard-soft text-hard" : "bg-again-soft text-again",
                      )}
                      aria-label={pct === null ? "未计分" : `正确率 ${pct}%`}
                    >
                      {pct ?? "—"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium group-hover:text-pine">{e.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
                        <span>{formatDateTime(e.startedAt, tz)}</span>
                        <span>· {e.total} 道</span>
                        {e.elapsedMs !== null && (
                          <span className="inline-flex items-center gap-1">
                            · <Clock className="size-3" aria-hidden="true" />
                            {describeDuration(e.elapsedMs)}
                          </span>
                        )}
                        {e.autoSubmitted && <Badge tone="outline">到时自动交卷</Badge>}
                        {e.judging && !e.judging.stopped ? <Badge tone="pine">编程题判题中</Badge> : pendingRatings > 0 && <Badge tone="pine">{pendingRatings} 道待自评</Badge>}
                      </span>
                    </span>
                  </Link>
                  <DeleteExamButton examId={e.id} title={e.title} />
                </li>
              );
            })}
          </ul>
        )
      )}
    </div>
  );
}
