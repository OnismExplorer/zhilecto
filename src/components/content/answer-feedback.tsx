"use client";

import { clsx } from "clsx";
import { Flame, HeartHandshake } from "lucide-react";
import { useMemo } from "react";
import { feedbackHint, feedbackLine, feedbackTone, streakLine } from "@/lib/feedback";
import { StreakFlame } from "./streak-flame";

const SPARK_COLORS = ["var(--good)", "#7fbe7b", "#e3b866", "#a8d5a2", "var(--pine)"];

/**
 * What the learner sees right after an answer is graded. Right: a check that draws itself, a
 * burst of sparks and a streak counter; partly right: a nudge; wrong: comfort and a gentle rock
 * of the icon. Lines have no closing full stop. `animate` is off when looking back.
 */
export function AnswerFeedback({
  correct,
  score,
  seed,
  streak = 0,
  broke = 0,
  animate = true,
}: {
  correct: boolean | null;
  score: number | null;
  seed: string;
  /** Right answers in a row, this one included. */
  streak?: number;
  /** The streak this answer broke (a wrong answer after two or more right ones). */
  broke?: number;
  animate?: boolean;
}) {
  const tone = feedbackTone(correct, score);
  const sparks = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        a: `${(360 / 14) * i + ((i * 37) % 17)}deg`,
        d: `${34 + ((i * 53) % 26)}px`,
        delay: `${(i % 4) * 30}ms`,
        color: SPARK_COLORS[i % SPARK_COLORS.length],
      })),
    [],
  );
  return (
    <div
      role="status"
      className={clsx(
        "relative mt-6 flex items-center gap-4 rounded-2xl border px-4 py-3.5",
        animate && "animate-pop",
        tone === "right" && "border-good/30 bg-good-soft text-good",
        tone === "partial" && "border-hard/30 bg-hard-soft text-hard",
        tone === "wrong" && "border-again/25 bg-again-soft text-again",
      )}
    >
      <span className="relative flex size-11 shrink-0 items-center justify-center" aria-hidden="true">
        {tone === "right" ? (
          <>
            {animate && sparks.map((s, i) => <span key={i} className="zl-spark" style={{ ["--a" as string]: s.a, ["--d" as string]: s.d, ["--delay" as string]: s.delay, background: s.color }} />)}
            <svg viewBox="0 0 44 44" className="size-11">
              <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeWidth="2.5" strokeOpacity="0.25" />
              <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={animate ? "zl-draw" : undefined} style={{ ["--len" as string]: 120 }} transform="rotate(-90 22 22)" />
              <path d="M14 22.5 L19.5 28 L30 16.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={animate ? "zl-draw" : undefined} style={{ ["--len" as string]: 30, ["--delay" as string]: "320ms" }} />
            </svg>
          </>
        ) : tone === "partial" ? (
          <svg viewBox="0 0 44 44" className="size-11">
            <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeWidth="2.5" strokeOpacity="0.25" />
            <circle
              cx="22"
              cy="22"
              r="19"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              transform="rotate(-90 22 22)"
              strokeDasharray={`${119.4 * Math.max(0.05, score ?? 0)} 200`}
            />
            <text x="22" y="26.5" textAnchor="middle" className="fill-current text-xs font-semibold">
              {Math.round((score ?? 0) * 100)}
            </text>
          </svg>
        ) : (
          <span className="flex size-11 items-center justify-center rounded-full bg-again/10">
            <HeartHandshake className={clsx("size-6", animate && "zl-rock")} />
          </span>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{feedbackLine(tone, seed)}</div>
        <div className="text-meta opacity-80">{feedbackHint(tone, score)}</div>
      </div>
      {tone === "right" && streak >= 2 && (
        <span className={clsx("inline-flex shrink-0 items-end gap-1.5 rounded-2xl bg-surface/80 py-1 pr-3 pl-2 shadow-soft", animate && "zl-streak")}>
          {animate ? <StreakFlame streak={streak} label={false} /> : <Flame className="size-4 text-hard" aria-hidden="true" />}
          <span className="pb-0.5 text-xs font-semibold text-hard">{streakLine(streak)}</span>
        </span>
      )}
      {tone !== "right" && broke >= 2 && (
        <span className="inline-flex shrink-0 items-end gap-1.5 rounded-2xl bg-surface/70 py-1 pr-3 pl-2 text-xs font-medium text-ink-3">
          {animate && <StreakFlame streak={0} brokeFrom={broke} label={false} />}
          <span className="pb-0.5">连对 {broke} 题中断了</span>
        </span>
      )}
    </div>
  );
}
