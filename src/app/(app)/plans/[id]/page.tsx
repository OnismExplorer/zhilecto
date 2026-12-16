import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { Meter, RatingBar } from "@/components/content/rating-bar";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { getProfile } from "@/features/practice/service";
import { getPlan, planProgress } from "@/features/plans/service";
import { planSprint } from "@/features/plans/sprint";
import { SprintCard } from "@/features/plans/components/sprint-card";
import { RetroCard } from "@/features/plans/components/retro-card";
import { OUTCOMES, pendingRetros, planRetro } from "@/features/plans/retro";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { listTopics } from "@/features/taxonomy/service";
import { PracticeFilteredButton } from "@/features/questions/components/practice-filtered-button";
import { PlanEditor } from "@/features/plans/components/plan-editor";
import { nestedTopics } from "@/lib/taxonomy";
import { Disclosure } from "@/components/ui/disclosure";
import type { TopicStat } from "@/features/insights/service";

export const metadata: Metadata = { title: "学习计划" };

export default async function PlanPage({ params }: PageProps<"/plans/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (tx) => {
    const plan = await getPlan(tx, id);
    if (!plan) return null;
    const tz = (await getProfile(tx, user.id)).timezone;
    const retroDue = (await pendingRetros(tx, tz)).find((r) => r.planId === plan.id) ?? null;
    return { progress: await planProgress(tx, plan, tz), sprint: await planSprint(tx, plan, tz), topics: await listTopics(tx), retroDue, retro: await planRetro(tx, plan) };
  });
  if (!data) notFound();
  const p = data.progress;
  return (
    <div>
      <BackLink href="/plans">学习计划</BackLink>
      <PageHeader
        eyebrow={p.status === "archived" ? "已归档" : p.targetRole || undefined}
        title={p.name}
        description={
          p.daysLeft !== null ? (
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="size-4" aria-hidden="true" />
              目标日期 {p.targetDate} · {p.daysLeft > 0 ? `还有 ${p.daysLeft} 天` : p.daysLeft === 0 ? "就是今天" : `已过 ${-p.daysLeft} 天`}
            </span>
          ) : undefined
        }
        actions={p.status === "active" && p.questions > 0 ? <PracticeFilteredButton params={{ plan: p.id }} filtered /> : undefined}
      />
      {data.retroDue && (
        <div className="mb-6">
          <RetroCard plan={data.retroDue} />
        </div>
      )}
      {data.retro && (
        <section aria-label="面试复盘" className="mb-6 rounded-2xl border border-line bg-surface p-5">
          <p className="text-meta font-semibold tracking-wide text-pine">面试复盘</p>
          <p className="mt-1 text-sm text-ink-2">
            {data.retro.outcome === "skipped" ? "没有复盘，计划已结束。" : `结果：${OUTCOMES[data.retro.outcome]}`}
            {data.retro.questionIds.length > 0 && ` · 记下了 ${data.retro.questionIds.length} 道面试真题`}
          </p>
          {data.retro.note && <p className="mt-2 whitespace-pre-wrap text-sm text-ink-3">{data.retro.note}</p>}
          {data.retro.questionIds.length > 0 && <PracticeTheseButton questionIds={data.retro.questionIds} size="sm" className="mt-3" label={`练这 ${data.retro.questionIds.length} 道真题`} />}
        </section>
      )}
      {data.sprint && (
        <div className="mb-6">
          <SprintCard sprint={data.sprint} showPlanLink={false} />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "今日已自评", value: `${p.ratedToday} / ${p.dailyGoal}`, meter: [p.ratedToday, p.dailyGoal] as const },
          { label: "至少复习过一次", value: `${p.reviewed} / ${p.questions}`, meter: [p.reviewed, p.questions] as const },
          { label: "当前到期", value: String(p.due), meter: null },
        ].map((c) => (
          <div key={c.label} className="rounded-2xl border border-line bg-surface p-5">
            <div className="text-sm text-ink-3">{c.label}</div>
            <div className="font-display tabular mt-1 text-3xl font-medium">{c.value}</div>
            {c.meter && (
              <div className="mt-3">
                <Meter value={c.meter[0]} max={c.meter[1]} label={c.label} />
              </div>
            )}
          </div>
        ))}
      </div>
      <section className="mt-10">
        <h2 className="mb-3 font-semibold">专题进度</h2>
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <ul className="divide-y divide-line">
            {p.stats.slice(0, SHOWN).map((s) => (
              <StatRow key={s.topicId ?? "none"} s={s} />
            ))}
            {p.stats.length === 0 && <li className="px-5 py-6 text-sm text-ink-3">这些专题下还没有题目</li>}
          </ul>
          {p.stats.length > SHOWN && (
            <Disclosure className="border-t border-line" summaryClassName="w-full justify-center px-4 py-3 text-sm font-medium text-pine" summary={<>展开其余 {p.stats.length - SHOWN} 个专题</>}>
              <ul className="divide-y divide-line border-t border-line">
                {p.stats.slice(SHOWN).map((s) => (
                  <StatRow key={s.topicId ?? "none"} s={s} />
                ))}
              </ul>
            </Disclosure>
          )}
        </div>
        <p className="mt-2 text-xs text-ink-3">自评分布统计近 30 天的记录，反映的是你的主观判断，不是正确率。</p>
      </section>
      {p.notes && (
        <section className="mt-10 rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed whitespace-pre-wrap text-ink-2">{p.notes}</section>
      )}
      <PlanEditor
        plan={{ ...p, stats: undefined }}
        topics={nestedTopics(data.topics).map((t) => ({ id: t.id, name: t.label, questionCount: t.questionCount, color: t.color }))}
      />
    </div>
  );
}

/** Topics shown before the rest of the plan's progress list is folded away. */
const SHOWN = 8;

function StatRow({ s }: { s: TopicStat }) {
  return (
    <li className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_200px_220px] sm:items-center sm:px-5">
      <div className="min-w-0">
        <Link href={`/questions?topic=${s.topicId ?? "none"}`} className="font-medium hover:text-pine">
          {s.name}
        </Link>
        <div className="text-xs text-ink-3">
          {s.questions} 道 · 到期 {s.due}
        </div>
      </div>
      <div>
        <div className="mb-1 text-xs text-ink-3">复习过 {s.reviewed} / {s.questions}</div>
        <Meter value={s.reviewed} max={s.questions} label={`${s.name} 覆盖`} />
      </div>
      <RatingBar again={s.again} hard={s.hard} good={s.good} />
    </li>
  );
}
