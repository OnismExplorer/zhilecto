"use client";

import { ArrowRight, Clock, Dumbbell, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Segmented } from "@/components/ui/choice";
import { Swap } from "@/components/ui/swap";
import { Button, buttonClass } from "@/components/ui/button";
import { callAction, type ActionResult } from "@/lib/result";
import { TypePicker, useTypeSelection } from "@/components/content/type-picker";
import { QUESTION_TYPES, type QuestionType } from "@/lib/question-types";
import { endOpenSessionAction, startDailySessionAction, startPracticeSessionAction } from "../actions";
import type { OpenSession } from "../service";
import type { PracticeConfig, PracticePreset } from "../practice-config";
import { planHint, type PlanStatus } from "../plan-status";
import { FreePractice, type PracticeTag, type PracticeTopic } from "./free-practice";

const PRESETS = [
  { minutes: 3, count: 3 },
  { minutes: 5, count: 5 },
  { minutes: 15, count: 10 },
];

type Mode = "review" | "practice";

/**
 * Starts practice. 按计划复习: what the schedule says is due, plus today's new questions (the
 * honest number is shown). 自由练习: see FreePractice.
 */
export function StartPanel({
  hasOpenSession,
  dueCount,
  newAvailable,
  status,
  reviewDone,
  topics,
  tags,
  presets,
  typeCounts,
}: {
  hasOpenSession: boolean;
  dueCount: number;
  newAvailable: number;
  /** Ready now, due again later today, or done for today (see planStatus). */
  status: PlanStatus;
  /** Shown in review mode when nothing is due and no new questions are left today. */
  reviewDone: string;
  topics: PracticeTopic[];
  tags: PracticeTag[];
  presets: PracticePreset[];
  typeCounts: Partial<Record<QuestionType, number>>;
}) {
  const router = useRouter();
  const available = dueCount + newAvailable;
  // 按计划复习 stays in view even when nothing is due right now: it says when the next one is.
  const [mode, setMode] = useState<Mode>("review");
  useRefreshWhenDue(status.kind === "later" ? status.nextDueAt : null);
  const [minutes, setMinutes] = useState(5);
  // The last free-practice setup started (reused by 结束它并新建).
  const [practice, setPractice] = useState<PracticeConfig | undefined>();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const { types, setTypes, mobile } = useTypeSelection();
  const reviewCount = Math.min(PRESETS.find((p) => p.minutes === minutes)!.count, available);
  const chosenTypes = types.length === QUESTION_TYPES.length ? undefined : types;

  function start(replaceOpen = false, config = practice) {
    setError(null);
    if (config) setPractice(config);
    startTransition(async () => {
      const res: ActionResult<{ sessionId: string }> = await callAction(() =>
        mode === "review" ? startDailySessionAction(minutes, replaceOpen, chosenTypes) : startPracticeSessionAction(config, replaceOpen),
      );
      if (res.ok) return router.push(`/practice/${res.data.sessionId}`);
      if (res.code === "CONFLICT" && typeof res.openSessionId === "string") return setConflict(res.openSessionId);
      if (res.code === "UNAUTHENTICATED") return router.push("/login?expired=1&next=/today");
      setError(res.fieldErrors ? Object.values(res.fieldErrors)[0] : res.message);
    });
  }

  return (
    <div>
      <Segmented
        aria-label="练习方式"
        value={mode}
        onChange={(m) => (setMode(m), setError(null))}
        options={[
          { value: "review", label: "按计划复习", hint: planHint(status) },
          { value: "practice", label: "自由练习", hint: "题型与数量自选" },
        ]}
      />

      <Swap k={mode} order={["review", "practice"]}>
        {mode === "review" ? (
          available > 0 ? (
            <div className="mt-6 grid gap-5 sm:grid-cols-[auto_1fr] sm:items-end">
              <fieldset>
                <legend className="mb-3 text-sm font-medium text-ink">这次有多少时间？</legend>
                <Segmented
                  aria-label="练习时长"
                  size="lg"
                  value={String(minutes)}
                  onChange={(v) => setMinutes(Number(v))}
                  options={PRESETS.map((p) => ({ value: String(p.minutes), label: `${p.minutes} 分钟`, hint: `${Math.min(p.count, available)} 道` }))}
                />
              </fieldset>
              <div className="order-3 sm:order-none sm:justify-self-end">
                <Button variant="primary" size="lg" loading={pending} onClick={() => start(false)} className="w-full sm:w-auto sm:min-w-44">
                  {!pending && <Play className="size-4 fill-current" aria-hidden="true" />}
                  开始复习 · {reviewCount} 道
                </Button>
              </div>
              <div className="sm:col-span-2">
                <TypePicker value={types} onChange={setTypes} mobile={mobile} legend="混合题型" />
              </div>
              <p className="text-meta text-ink-3 sm:col-span-2">
                今天按复习计划还有 {available} 道：到期 {dueCount} 道、新题 {newAvailable} 道（受每日新题上限限制）。先做到期题，不足时补充新题；
                {available < 10 && "想多做一些，可以切换到「自由练习」。"}顶部计时只作参考，随时可以结束。
              </p>
            </div>
          ) : status.kind === "later" ? (
            <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between" role="status">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <Clock className="size-[18px] text-pine" aria-hidden="true" />
                  下一道在 {status.nextLabel} 到期
                </h2>
                <p className="mt-1 text-sm text-ink-3">
                  今天还有 {status.laterToday} 道题稍后到期（比如刚选了「不会」的题），到时间这里会出现「开始复习」，不用刷新页面。等待时可以先自由练习。
                </p>
              </div>
              <Button variant="soft" onClick={() => setMode("practice")}>
                <Dumbbell className="size-4" aria-hidden="true" />
                先去自由练习
              </Button>
            </div>
          ) : (
            <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold">今天的复习已全部完成</h2>
                <p className="mt-1 text-sm text-ink-3">{reviewDone}</p>
              </div>
              <Button variant="soft" onClick={() => setMode("practice")}>
                <Dumbbell className="size-4" aria-hidden="true" />
                去自由练习
              </Button>
            </div>
          )
        ) : (
          <FreePractice topics={topics} tags={tags} typeCounts={typeCounts} presets={presets} types={types} setTypes={setTypes} mobile={mobile} pending={pending} onStart={(c) => start(false, c)} />
        )}
      </Swap>
      {error && (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      )}
      {conflict && (
        <Alert
          tone="warning"
          className="mt-4"
          title={hasOpenSession ? "还有一次未结束的练习" : "检测到未结束的练习"}
          actions={
            <>
              <Link href={`/practice/${conflict}`} className={buttonClass("secondary", "sm")}>
                继续上次
              </Link>
              <Button size="sm" variant="ghost" onClick={() => start(true)} disabled={pending}>
                结束它并新建
              </Button>
            </>
          }
        >
          同一时间只保留一次练习，避免进度分散。
        </Alert>
      )}
    </div>
  );
}

/**
 * Re-reads the page when the next question falls due, so 稍后到期 turns into 开始复习 on its own.
 * Timers sleep with the tab, so coming back to the tab checks again.
 */
function useRefreshWhenDue(due: Date | null) {
  const router = useRouter();
  const at = due?.getTime() ?? null;
  useEffect(() => {
    if (at === null) return;
    const check = () => {
      if (Date.now() >= at) router.refresh();
    };
    // A second of slack: the server compares with its own clock.
    const timer = setTimeout(() => router.refresh(), Math.min(Math.max(0, at - Date.now()) + 1000, 2 ** 31 - 1));
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [at, router]);
}

export function ContinueCard({ session }: { session: OpenSession }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const done = session.rated + session.skipped;
  const pct = session.total ? Math.round((done / session.total) * 100) : 0;

  return (
    <section className="mb-6 flex flex-col gap-4 rounded-card border border-line bg-surface bg-[radial-gradient(60%_160%_at_0%_50%,color-mix(in_oklab,var(--jade)_14%,transparent),transparent_70%),radial-gradient(36%_130%_at_100%_0%,color-mix(in_oklab,var(--sun)_11%,transparent),transparent_70%)] p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] sm:flex-row sm:items-center sm:p-6">
      <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-[color-mix(in_oklab,var(--pine)_86%,white)] to-pine text-on-pine shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_4px_12px_-6px_color-mix(in_oklab,var(--pine)_70%,transparent)]">
        <Pause className="size-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold text-ink">继续上次的练习</h2>
        <p className="mt-0.5 text-sm text-ink-2">
          已完成 {done} / {session.total} 道 · 还剩 {session.pending} 道
          {session.kind === "custom" && " · 自由练习"}
        </p>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
          <div className="h-full rounded-full bg-gradient-to-r from-jade to-pine transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        {error && <p className="mt-2 text-sm text-again">{error}</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        <Button
          variant="ghost"
          loading={pending}
          onClick={() =>
            startTransition(async () => {
              const res = await callAction(() => endOpenSessionAction());
              if (res.ok) router.refresh();
              else setError(res.message);
            })
          }
        >
          结束
        </Button>
        <Link href={`/practice/${session.id}`} className={buttonClass("primary", "md", "flex-1 sm:flex-none")}>
          继续
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
