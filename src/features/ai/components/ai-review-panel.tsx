"use client";

import { Lightbulb, Sparkles, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { aiReviewItemAction, aiSimilarQuestionsAction } from "../actions";
import type { AiReview } from "../schemas";

/**
 * After a wrong answer: AI explains where it went wrong (saved with the attempt), and 举一反三
 * drafts a few new questions on the same point into the drafts inbox.
 */
export function AiReviewPanel({
  enabled,
  sessionId,
  itemId,
  questionId,
  review: initial,
  similar = true,
  onReview,
}: {
  enabled: boolean;
  sessionId: string;
  itemId: string;
  questionId: string;
  review: AiReview | null;
  /** Offer 举一反三 (not for coding questions). */
  similar?: boolean;
  onReview?: (r: AiReview) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [review, setReview] = useState(initial);
  const [busy, setBusy] = useState<"review" | "similar" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState("3");
  if (!enabled && !review) return null;

  async function analyse() {
    setBusy("review");
    setError(null);
    const res = await callAction(() => aiReviewItemAction(sessionId, itemId));
    setBusy(null);
    if (!res.ok) return setError(res.message);
    setReview(res.data);
    onReview?.(res.data);
  }

  async function makeSimilar() {
    setBusy("similar");
    setError(null);
    const res = await callAction(() => aiSimilarQuestionsAction(questionId, Number(count)));
    setBusy(null);
    if (!res.ok) return setError(res.message);
    toast({
      tone: "success",
      title: `已生成 ${res.data.count} 道相似题`,
      description: "在「AI 助手 → 待确认」中检查后加入题库。",
      action: { label: "去确认", onClick: () => router.push("/manage/ai") },
      duration: 8000,
    });
  }

  return (
    <section className="mt-6 animate-reveal rounded-2xl border border-pine/20 bg-surface p-5 shadow-soft sm:p-6" aria-label="AI 错因分析">
      {review ? (
        <>
          <h2 className="flex items-center gap-1.5 text-meta font-semibold tracking-wide text-pine">
            <Sparkles className="size-4" aria-hidden="true" />
            AI 错因分析
          </h2>
          <p className="mt-2 text-body font-medium text-ink">{review.diagnosis}</p>
          {review.misconception && (
            <p className="mt-2 rounded-xl bg-again-soft/60 px-3 py-2 text-sm text-again">
              <span className="font-medium">可能的误区：</span>
              {review.misconception}
            </p>
          )}
          <Markdown className="mt-3">{review.explanation_md}</Markdown>
          {review.tips.length > 0 && (
            <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
              {review.tips.map((t) => (
                <li key={t} className="flex gap-2">
                  <Lightbulb className="mt-0.5 size-4 shrink-0 text-hard" aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-2xs text-ink-3">由 {review.model} 生成，仅供参考，以参考答案为准。</p>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Sparkles className="size-4 text-pine" aria-hidden="true" />
              为什么错了？
            </h2>
            <p className="mt-0.5 text-xs text-ink-3">把题目、标准答案和你的回答发给 AI，分析错在哪里、可能的误区和正确思路。</p>
          </div>
          <Button variant="secondary" size="sm" loading={busy === "review"} disabled={!!busy} onClick={() => void analyse()}>
            AI 分析错因
          </Button>
        </div>
      )}
      {similar && enabled && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <span className="mr-auto flex items-center gap-1.5 text-sm text-ink-2">
            <Wand2 className="size-4 text-pine" aria-hidden="true" />
            举一反三：换个角度再考一次
          </span>
          <Segmented aria-label="相似题数量" size="sm" value={count} onChange={setCount} options={["1", "3", "5"].map((n) => ({ value: n, label: `${n} 道` }))} />
          <Button variant="soft" size="sm" loading={busy === "similar"} disabled={!!busy} onClick={() => void makeSimilar()}>
            生成相似题
          </Button>
        </div>
      )}
      {error && (
        <p className="mt-3 text-sm text-again" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
