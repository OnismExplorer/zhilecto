"use client";

import clsx from "clsx";
import { MessageSquareQuote } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { callAction } from "@/lib/result";
import { saveRetroAction } from "../actions";
import { retroLines } from "../retro-lines";

const OUTCOMES = [
  ["passed", "通过了"],
  ["waiting", "等结果"],
  ["failed", "没通过"],
  ["private", "不方便说"],
] as const;
type Outcome = (typeof OUTCOMES)[number][0];

/**
 * 面试复盘 (Today and the plan's page, after the interview date): how it went and the questions
 * asked, one per line; they go into the library as new, starred 面试真题.
 */
export function RetroCard({ plan }: { plan: { planId: string; name: string; targetRole: string; daysAgo: number } }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [questions, setQuestions] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ids: string[]; created: number; existing: number } | "skipped" | null>(null);
  const [pending, start] = useTransition();
  const count = retroLines(questions).length;

  const save = (skip: boolean) =>
    start(async () => {
      setError(null);
      const res = await callAction(() => saveRetroAction(plan.planId, skip ? { outcome: "skipped" } : { outcome: outcome ?? "private", questions, note }));
      if (!res.ok) return setError(res.message);
      setDone(skip ? "skipped" : res.data);
    });

  if (done)
    return (
      <section aria-label="面试复盘" className="rounded-card border border-line bg-surface p-5 sm:p-6">
        {done === "skipped" ? (
          <p className="text-sm text-ink-2">已结束「{plan.name}」这个计划。下一场面试，新建一个计划就好。</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink-2" data-testid="retro-done">
              {done.ids.length
                ? `记下了 ${done.ids.length} 道面试真题${done.existing ? `（其中 ${done.existing} 道题库里本来就有）` : ""}，都已收藏，标签「面试真题」。答案可以之后再补。`
                : "复盘已保存。"}
              「{plan.name}」这个计划已结束。
            </p>
            {done.ids.length > 0 && <PracticeTheseButton questionIds={done.ids} variant="primary" label={`现在就过一遍这 ${done.ids.length} 道`} />}
          </div>
        )}
      </section>
    );

  return (
    <section aria-label="面试复盘" className="space-y-4 rounded-card border border-pine/25 bg-[color-mix(in_oklab,var(--pine)_6%,var(--surface))] p-5 sm:p-6">
      <div>
        <p className="flex items-center gap-1.5 text-meta font-semibold tracking-wide text-pine">
          <MessageSquareQuote className="size-4" aria-hidden="true" />
          面试复盘
        </p>
        <h2 className="mt-1 text-lg font-semibold">
          「{plan.name}」面试怎么样？
          <span className="ml-2 text-sm font-normal text-ink-3">{plan.daysAgo === 1 ? "昨天" : `${plan.daysAgo} 天前`}</span>
        </h2>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="面试结果">
        {OUTCOMES.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={outcome === k}
            onClick={() => setOutcome(k)}
            className={clsx("zl-press rounded-full border px-3 py-1.5 text-sm", outcome === k ? "border-pine bg-pine-soft text-pine" : "border-line bg-surface text-ink-2 hover:bg-wash-2")}
          >
            {label}
          </button>
        ))}
      </div>
      <Field label="被问到的题" htmlFor={`retro-q-${plan.planId}`} hint="一行一道，写几个关键词就行，答案之后再补。会存进题库并收藏，作为新题进入复习。">
        <Textarea id={`retro-q-${plan.planId}`} rows={5} value={questions} onChange={(e) => setQuestions(e.target.value)} placeholder={"Redis 为什么快\n手写 LRU\n项目里最难的一个问题"} />
      </Field>
      <Field label="感受和要改进的地方（可选）" htmlFor={`retro-n-${plan.planId}`}>
        <Textarea id={`retro-n-${plan.planId}`} rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={pending} disabled={!outcome && !count && !note.trim()} onClick={() => save(false)}>
          {count ? `保存复盘，存入 ${count} 道题` : "保存复盘"}
        </Button>
        <Button variant="ghost" loading={pending} onClick={() => save(true)}>
          跳过，结束计划
        </Button>
      </div>
    </section>
  );
}

type RetroPlan = Parameters<typeof RetroCard>[0]["plan"];

/**
 * Today's 面试复盘 cards. Saving archives the plan, so the page's next render no longer lists it;
 * a card seen here stays (showing what was saved and 现在就过一遍) until the page is left.
 */
export function RetroCards({ plans }: { plans: RetroPlan[] }) {
  const [shown, setShown] = useState(plans);
  const added = plans.filter((p) => !shown.some((s) => s.planId === p.planId));
  if (added.length) setShown([...shown, ...added]);
  return [...shown, ...added].map((p) => (
    <div key={p.planId} className="mb-6">
      <RetroCard plan={p} />
    </div>
  ));
}
