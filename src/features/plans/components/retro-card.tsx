"use client";

import clsx from "clsx";
import { MessageSquareQuote } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { callAction, type ActionResult } from "@/lib/result";
import { saveRetroAction } from "../actions";
import { retroLines } from "../retro-lines";

const OUTCOMES = [
  ["passed", "通过了"],
  ["waiting", "等结果"],
  ["failed", "没通过"],
  ["private", "不方便说"],
] as const;

export type RetroSaved = { ids: string[]; created: number; existing: number };
type RetroValues = { outcome: string; questions?: string; note?: string };

/**
 * 面试复盘: how an interview went and the questions asked, one per line; they go into the library as
 * new, starred 面试真题. Used for a plan's interview day and for each round of an application.
 */
export function RetroForm({
  id,
  name,
  daysAgo,
  outcomes = OUTCOMES,
  onSave,
  skipLabel,
  skipped,
  after,
}: {
  id: string;
  name: string;
  daysAgo: number;
  outcomes?: readonly (readonly [string, string])[];
  onSave: (v: RetroValues) => Promise<ActionResult<RetroSaved>>;
  skipLabel: string;
  /** Said once it is skipped, and after what was saved. */
  skipped: ReactNode;
  after?: ReactNode;
}) {
  const [outcome, setOutcome] = useState<string | null>(null);
  const [questions, setQuestions] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<RetroSaved | "skipped" | null>(null);
  const [pending, start] = useTransition();
  const count = retroLines(questions).length;

  const save = (skip: boolean) =>
    start(async () => {
      setError(null);
      const res = await callAction(() => onSave(skip ? { outcome: "skipped" } : { outcome: outcome ?? outcomes.at(-1)![0], questions, note }));
      if (!res.ok) return setError(res.message);
      setDone(skip ? "skipped" : res.data);
    });

  if (done)
    return (
      <section aria-label="面试复盘" className="rounded-card border border-line bg-surface p-5 sm:p-6">
        {done === "skipped" ? (
          <p className="text-sm text-ink-2">{skipped}</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink-2" data-testid="retro-done">
              {done.ids.length
                ? `记下了 ${done.ids.length} 道面试真题${done.existing ? `（其中 ${done.existing} 道题库里本来就有）` : ""}，都已收藏，标签「面试真题」。答案可以之后再补。`
                : "复盘已保存。"}
              {after}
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
          「{name}」面试怎么样？
          <span className="ml-2 text-sm font-normal text-ink-3">{daysAgo === 0 ? "今天" : daysAgo === 1 ? "昨天" : `${daysAgo} 天前`}</span>
        </h2>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="面试结果">
        {outcomes.map(([k, label]) => (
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
      <Field label="被问到的题" htmlFor={`retro-q-${id}`} hint="一行一道，写几个关键词就行，答案之后再补。会存进题库并收藏，作为新题进入复习。">
        <Textarea id={`retro-q-${id}`} rows={5} value={questions} onChange={(e) => setQuestions(e.target.value)} placeholder={"Redis 为什么快\n手写 LRU\n项目里最难的一个问题"} />
      </Field>
      <Field label="感受和要改进的地方（可选）" htmlFor={`retro-n-${id}`}>
        <Textarea id={`retro-n-${id}`} rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={pending} disabled={!outcome && !count && !note.trim()} onClick={() => save(false)}>
          {count ? `保存复盘，存入 ${count} 道题` : "保存复盘"}
        </Button>
        <Button variant="ghost" loading={pending} onClick={() => save(true)}>
          {skipLabel}
        </Button>
      </div>
    </section>
  );
}

/** The 复盘 of a plan's interview (Today and the plan's page, after its target date). */
export function RetroCard({ plan }: { plan: { planId: string; name: string; targetRole: string; daysAgo: number } }) {
  return (
    <RetroForm
      id={plan.planId}
      name={plan.name}
      daysAgo={plan.daysAgo}
      onSave={(v) => saveRetroAction(plan.planId, v)}
      skipLabel="跳过，结束计划"
      skipped={`已结束「${plan.name}」这个计划。下一场面试，新建一个计划就好。`}
      after={`「${plan.name}」这个计划已结束。`}
    />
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
