import type { Metadata } from "next";
import { CalendarClock, Target } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Tooltip } from "@/components/ui/tooltip";
import { Meter } from "@/components/content/rating-bar";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { getProfile } from "@/features/practice/service";
import { listPlans, planProgress } from "@/features/plans/service";
import { listTopics } from "@/features/taxonomy/service";
import { PlanForm } from "@/features/plans/components/plan-form";
import { JdPlanButton } from "@/features/plans/components/jd-plan-dialog";
import { aiEnabled } from "@/features/ai/client";
import { nestedTopics } from "@/lib/taxonomy";

export const metadata: Metadata = { title: "学习计划" };

export default async function PlansPage() {
  const user = await requireUser();
  const ai = await aiEnabled(user.id);
  const { plans, topics, archived } = await withUser(user.id, async (tx) => {
    const tz = (await getProfile(tx, user.id)).timezone;
    const active = await listPlans(tx, "active");
    return {
      plans: await Promise.all(active.map((p) => planProgress(tx, p, tz))),
      archived: await listPlans(tx, "archived"),
      topics: await listTopics(tx),
    };
  });
  return (
    <div>
      <PageHeader
        title="学习计划"
        description="围绕目标岗位和面试日期，选定要准备的专题，每天按计划练习。进度全部来自你的真实自评。"
        actions={<JdPlanButton aiEnabled={ai} />}
      />
      {/* Wide screens: the plans on the left, the form for a new one kept in view beside them. */}
      <div className="grid items-start gap-x-8 gap-y-10 @5xl/page:grid-cols-[minmax(0,1fr)_24rem] @7xl/page:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="min-w-0">
          {plans.length === 0 ? (
            <EmptyState icon={<Target className="size-5" />} title="还没有学习计划">
              在这里创建第一个计划：选择专题、目标日期和每天想完成的题量。
            </EmptyState>
          ) : (
            <ul className="grid gap-3 @3xl/page:grid-cols-2">
              {plans.map((p) => (
                <li key={p.id}>
                  <Link href={`/plans/${p.id}`} className="zl-breathe group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] hover:border-line-strong">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate font-semibold group-hover:text-pine">{p.name}</div>
                        {p.targetRole && <div className="mt-0.5 truncate text-sm text-ink-3">{p.targetRole}</div>}
                      </div>
                      {p.daysLeft !== null && (
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-pine-soft px-2.5 py-1 text-xs font-medium text-pine">
                          <CalendarClock className="size-3.5" aria-hidden="true" />
                          {p.daysLeft > 0 ? `还有 ${p.daysLeft} 天` : p.daysLeft === 0 ? "就是今天" : `已过 ${-p.daysLeft} 天`}
                        </span>
                      )}
                    </div>
                    <div className="mt-4 space-y-3 text-sm">
                      <div>
                        <div className="mb-1 flex justify-between text-ink-3">
                          <span>今日 {p.ratedToday} / {p.dailyGoal} 道</span>
                        </div>
                        <Meter value={p.ratedToday} max={p.dailyGoal} label="今日进度" />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-ink-3">
                          <span>已复习过 {p.reviewed} / {p.questions} 道</span>
                          {p.due > 0 && <span className="text-hard">{p.due} 道到期</span>}
                        </div>
                        <Meter value={p.reviewed} max={p.questions} label="覆盖进度" />
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-1.5" aria-label={`包含 ${p.topics.length} 个专题：${p.topics.map((t) => t.name).join("、")}`}>
                      {p.topics.slice(0, 4).map((t) => (
                        <span key={t.id} className="max-w-40 truncate rounded-md bg-paper-2 px-2 py-0.5 text-xs text-ink-2">
                          {t.name}
                        </span>
                      ))}
                      {p.topics.length > 4 && (
                        <Tooltip tone="paper" title="还有这些专题" content={p.topics.slice(4).map((t) => t.name).join("、")} className="max-w-64">
                          <span tabIndex={0} className="shrink-0 cursor-default whitespace-nowrap rounded-md bg-pine-soft px-2 py-0.5 text-xs font-medium text-pine outline-none focus-visible:ring-2 focus-visible:ring-pine/40">
                            +{p.topics.length - 4} 个专题
                          </span>
                        </Tooltip>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {archived.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 text-sm font-semibold text-ink-3">已归档</h2>
              <ul className="flex flex-wrap gap-2">
                {archived.map((p) => (
                  <li key={p.id}>
                    <Link href={`/plans/${p.id}`} className="inline-flex h-10 items-center rounded-xl border border-line px-3 text-sm text-ink-2 hover:bg-surface">
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <section className="@container rounded-2xl border border-line bg-surface p-5 sm:p-6 @5xl/page:sticky @5xl/page:top-8">
          <h2 className="mb-4 font-semibold">新建计划</h2>
          <PlanForm topics={nestedTopics(topics).map((t) => ({ id: t.id, name: t.label, questionCount: t.questionCount, color: t.color }))} />
        </section>
      </div>
    </div>
  );
}
