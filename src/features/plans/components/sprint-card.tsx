import { Flag } from "lucide-react";
import Link from "next/link";
import { Meter } from "@/components/content/rating-bar";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { countdownText, type Sprint } from "../sprint";

/**
 * 面试冲刺 card (Today and the plan's page): the countdown, how much of the plan is likely
 * remembered on the day, today's share and the buttons that start it. The day before and on the
 * day, 考前速览 goes over the weakest questions with their answers shown.
 */
export function SprintCard({ sprint: s, showPlanLink = true }: { sprint: Sprint; showPlanLink?: boolean }) {
  const pct = Math.round(s.recall * 100);
  const left = Math.max(0, s.todayTarget - s.doneToday);
  return (
    <section aria-label="面试冲刺" className="relative overflow-hidden rounded-card border border-pine/25 bg-[color-mix(in_oklab,var(--pine)_6%,var(--surface))] p-5 shadow-[inset_0_1px_0_var(--edge-light)] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-meta font-semibold tracking-wide text-pine">
            <Flag className="size-4" aria-hidden="true" />
            面试冲刺
          </p>
          <h2 className="mt-1 truncate text-lg font-semibold">
            {showPlanLink ? (
              <Link href={`/plans/${s.planId}`} className="hover:text-pine">
                {s.name}
              </Link>
            ) : (
              s.name
            )}
            {s.targetRole && <span className="ml-2 text-sm font-normal text-ink-3">{s.targetRole}</span>}
          </h2>
        </div>
        <p className="text-right">
          <span className="font-display tabular block text-2xl font-medium" data-testid="sprint-countdown">
            {countdownText(s.daysLeft)}
          </span>
          <span className="text-xs text-ink-3">{s.targetDate}</span>
        </p>
      </div>

      {s.total === 0 ? (
        <p className="mt-4 text-sm text-ink-3">这个计划的专题里还没有题目，先录入或导入一些吧。</p>
      ) : (
        <>
          <div className="mt-4">
            <p className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span className="text-ink-2">按现在的记忆，面试那天预计记得</span>
              <span className="font-display tabular text-xl font-medium" data-testid="sprint-recall">
                {pct}%
              </span>
            </p>
            <Meter value={pct} max={100} label="面试当天的预计记忆" />
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3 tabular">
              <span>
                稳了 <b className="font-semibold text-good">{s.ready}</b>
              </span>
              <span>
                可能会忘 <b className="font-semibold text-hard">{s.atRisk}</b>
              </span>
              <span>
                还没学 <b className="font-semibold text-again">{s.unseen}</b>
              </span>
              <span>共 {s.total} 道</span>
            </p>
          </div>

          {s.daysLeft > 0 && s.todayTarget > 0 && (
            <div className="mt-4">
              <p className="mb-1 text-sm text-ink-3 tabular">
                今日冲刺 {s.doneToday} / {s.todayTarget} 道{left === 0 && " · 今天的份完成了"}
              </p>
              <Meter value={s.doneToday} max={s.todayTarget} label="今日冲刺进度" />
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            {s.todayIds.length > 0 ? (
              <PracticeTheseButton
                questionIds={s.todayIds}
                variant="primary"
                label={left > 0 && s.daysLeft > 0 ? `冲刺今天的 ${s.todayIds.length} 道` : `再练 ${s.todayIds.length} 道最容易忘的`}
              />
            ) : (
              <p className="text-sm text-good">计划里的题面试那天大概率都记得，保持节奏就好。</p>
            )}
            {s.glanceIds.length > 0 && <PracticeTheseButton questionIds={s.glanceIds} recite icon="recite" label={`考前速览 ${s.glanceIds.length} 道`} />}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-ink-3">
            按记忆模型预测每道题到面试那天还记得多少，先练最可能忘的（不只是今天到期的），剩下的平均分到面试前的每一天。
          </p>
        </>
      )}
    </section>
  );
}
