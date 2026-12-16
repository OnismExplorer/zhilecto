"use client";

import { Gauge, Lightbulb, Sparkles } from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import type { CodingLanguage } from "@/lib/question-types";
import { aiCodeReviewAction, aiCodingHintAction } from "../actions";
import type { CodeReview, CodingHint } from "../schemas";

export const HINT_LEVELS = 3;

/**
 * 分级提示: up to three hints, each giving away a little more (a direction, then the key steps,
 * then pseudocode) — never the reference code. The parent keeps the hints, so they survive
 * re-renders, and knows a hint was used (an accepted answer then counts as 模糊 at best).
 */
export function CodingHints({
  questionId,
  code,
  language,
  hints,
  onHint,
}: {
  questionId: string;
  code: string;
  language: CodingLanguage;
  hints: CodingHint[];
  onHint: (h: CodingHint) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = hints.length + 1;

  async function ask() {
    setBusy(true);
    setError(null);
    const res = await callAction(() => aiCodingHintAction({ questionId, level: next, code, language }));
    setBusy(false);
    if (!res.ok) return setError(res.message);
    onHint(res.data);
  }

  return (
    <section className="space-y-2.5 rounded-2xl border border-sun/30 bg-[color-mix(in_oklab,var(--sun)_8%,var(--surface))] p-4" aria-label="AI 提示">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-meta font-semibold tracking-wide text-ink-2">
          <Lightbulb className="size-4 text-hard" aria-hidden="true" />
          AI 分级提示
        </h3>
        <span className="text-xs text-ink-3">一次多给一点思路，不给代码；用过提示后通过记为「模糊」</span>
        {next <= HINT_LEVELS && (
          <Button size="sm" variant="secondary" className="ml-auto" loading={busy} onClick={() => void ask()}>
            {!busy && <Lightbulb className="size-4" aria-hidden="true" />}
            {hints.length ? `再给一点提示（${next} / ${HINT_LEVELS}）` : `给我一点提示（1 / ${HINT_LEVELS}）`}
          </Button>
        )}
      </div>
      {hints.map((h) => (
        <div key={h.level} className="rounded-xl bg-surface/80 px-3 py-2.5">
          <p className="mb-1 text-xs font-medium text-hard">提示 {h.level}</p>
          <Markdown>{h.hintMd}</Markdown>
        </div>
      ))}
      {error && (
        <p className="text-sm text-again" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** 代码点评 of an accepted answer: complexity, edge cases an interviewer would ask about, readability, a better way. */
export function CodeReviewPanel({ questionId, code, language }: { questionId: string; code: string; language: CodingLanguage }) {
  const [review, setReview] = useState<CodeReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setError(null);
    const res = await callAction(() => aiCodeReviewAction({ questionId, code, language }));
    setBusy(false);
    if (!res.ok) return setError(res.message);
    setReview(res.data);
  }

  return (
    <section className="space-y-3 rounded-2xl border border-pine/20 bg-pine-soft/30 p-4" aria-label="AI 代码点评">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-meta font-semibold tracking-wide text-ink-2">
          <Sparkles className="size-4 text-pine" aria-hidden="true" />
          AI 代码点评
        </h3>
        <span className="text-xs text-ink-3">通过只是开始：复杂度、边界情况、可读性</span>
        {!review && (
          <Button size="sm" variant="secondary" className="ml-auto" loading={busy} onClick={() => void ask()}>
            {!busy && <Sparkles className="size-4" aria-hidden="true" />}
            点评这份代码
          </Button>
        )}
      </div>
      {review && (
        <div className="space-y-3 text-sm">
          <p className="text-body text-ink">{review.summary}</p>
          <p className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-xs">
              <Gauge className="size-3.5 text-pine" aria-hidden="true" />
              时间 {review.time_complexity || "—"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-xs">
              <Gauge className="size-3.5 text-pine" aria-hidden="true" />
              空间 {review.space_complexity || "—"}
            </span>
          </p>
          {review.edge_cases.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-hard">面试官可能追问的边界</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {review.edge_cases.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {review.readability.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-ink-3">可读性</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {review.readability.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {review.better_md.trim() && (
            <div>
              <p className="mb-1 text-xs font-medium text-pine">更好的写法</p>
              <Markdown>{review.better_md}</Markdown>
            </div>
          )}
        </div>
      )}
      {error && (
        <p className="text-sm text-again" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
