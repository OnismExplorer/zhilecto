"use client";

import { clsx } from "clsx";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RATING_LABEL } from "@/lib/review/scheduler";
import type { AiFeedback } from "../schemas";

/** AI scoring of an open answer: shown as advice next to the user's own rating. */
/** AI score of an open answer (or the button to request one). Advice only. */
export function AiPanel({ enabled, feedback, busy, onRequest }: { enabled: boolean; feedback: AiFeedback | null; busy: boolean; onRequest: () => void }) {
  if (!enabled && !feedback) return null;
  if (!feedback) {
    return (
      <div className="mt-6">
        <Button variant="secondary" loading={busy} onClick={onRequest}>
          <Sparkles className="size-4" aria-hidden="true" />
          AI 评测我的回答
        </Button>
        <p className="mt-1.5 text-xs text-ink-3">把你的回答和参考答案发给 AI 打分（百分制），结果仅供参考。</p>
      </div>
    );
  }
  const color = feedback.score >= 85 ? "text-good" : feedback.score >= 60 ? "text-hard" : "text-again";
  return (
    <div className="mt-6 animate-reveal rounded-2xl border border-line bg-surface p-5 shadow-soft">
      <div className="flex items-center gap-4">
        <div className={clsx("font-display tabular text-numeral leading-none font-medium", color)}>{feedback.score}</div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            <Sparkles className="size-4 text-pine" aria-hidden="true" />
            AI 评分 · 建议自评「{RATING_LABEL[feedback.suggestion]}」
          </div>
          <p className="mt-0.5 text-sm text-ink-2">{feedback.summary}</p>
        </div>
      </div>
      {(feedback.strengths.length > 0 || feedback.missing.length > 0) && (
        <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          {feedback.strengths.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium text-good">答到的要点</div>
              <ul className="list-disc space-y-0.5 pl-4 text-ink-2">
                {feedback.strengths.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {feedback.missing.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium text-again">遗漏或不准确</div>
              <ul className="list-disc space-y-0.5 pl-4 text-ink-2">
                {feedback.missing.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <p className="mt-3 text-2xs text-ink-3">由 {feedback.model} 生成，可能有误；最终以你的自评为准。</p>
    </div>
  );
}
