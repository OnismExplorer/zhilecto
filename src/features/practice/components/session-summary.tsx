"use client";

import { BookOpen } from "lucide-react";
import { PracticeTheseButton } from "./practice-these";
import { NextCodingSuggestions } from "./next-coding";
import Link from "next/link";
import { ShareResultButton } from "@/features/share/components/share-result-button";
import { useMemo } from "react";
import { buttonClass } from "@/components/ui/button";
import { ResultReport, type ReviewItem } from "@/components/content/result-report";
import { computeAccuracy, itemScore } from "@/lib/metrics";
import { masteryGroups } from "@/lib/mastery";
import { RATING_LABEL } from "@/lib/review/scheduler";
import type { SessionItemView } from "../service";

/** End-of-session report: accuracy, time, encouragement and a review of what went wrong. */
export function SessionSummary({
  sessionId,
  items,
  kind,
  elapsedMs,
  onReviewWrong,
}: {
  sessionId: string;
  items: SessionItemView[];
  kind: "daily" | "custom";
  timezone: string;
  elapsedMs: number;
  /** Opens this session's wrong answers (read-only), starting at a question. */
  onReviewWrong?: (questionId: string) => void;
}) {
  const rated = items.filter((i) => i.status === "rated");
  const skipped = items.filter((i) => i.status === "skipped").length;
  const unavailable = items.filter((i) => i.status === "unavailable").length;
  const notDone = items.filter((i) => i.status === "pending").length;
  const accuracy = useMemo(
    () => computeAccuracy(items.map((i) => ({ type: i.type, isCorrect: i.isCorrect, score: i.score, rating: i.rating, counted: i.status === "rated" }))),
    [items],
  );
  const mastery = useMemo(
    () =>
      masteryGroups(
        items
          .filter((i) => i.status === "rated")
          .map((i) => ({
            questionId: i.questionId,
            prompt: i.title || i.prompt,
            topicId: i.topicId,
            topicName: i.topicName,
            topicColor: i.topicColor,
            tags: i.tags,
            knowledge: i.knowledge,
            score: itemScore({ type: i.type, isCorrect: i.isCorrect, score: i.score, rating: i.rating, counted: true }),
            wrong: isWrongItem(i),
          })),
      ),
    [items],
  );
  const wrong: ReviewItem[] = items
    .filter(isWrongItem)
    .map((i) => ({
      questionId: i.questionId,
      type: i.type,
      prompt: i.prompt,
      topicId: i.topicId,
      topicName: i.topicName,
      knowledge: i.knowledge,
      note: i.isCorrect === false ? ((i.score ?? 0) > 0 ? `部分正确 ${Math.round((i.score ?? 0) * 100)}%` : "回答错误") : `自评：${RATING_LABEL.again}`,
    }));

  return (
    <ResultReport
      title={rated.length > 0 ? "这一组完成了" : "练习已结束"}
      subtitle={
        <>
          {kind === "custom" ? "自由练习" : "今日复习"} · 已自评 {rated.length} 道 · 跳过 {skipped} 道
          {unavailable > 0 && ` · ${unavailable} 道已归档`}
          {notDone > 0 && ` · ${notDone} 道未作答`}
        </>
      }
      accuracy={accuracy}
      elapsedMs={elapsedMs}
      seed={items.map((i) => i.id).join("")}
      wrong={wrong}
      mastery={mastery}
      onOpenWrong={onReviewWrong}
      extra={rated.some((i) => i.type === "coding") ? <NextCodingSuggestions sessionId={sessionId} /> : undefined}
      actions={
        <>
          <Link href="/today" className={buttonClass("primary", "lg", "w-full")}>
            回到今日
          </Link>
          {wrong.length > 0 ? (
            <PracticeTheseButton questionIds={wrong.map((w) => w.questionId)} label={`立即重练 ${wrong.length} 道错题`} size="lg" className="w-full" icon="retry" />
          ) : (
            <Link href="/knowledge" className={buttonClass("secondary", "lg", "w-full")}>
              <BookOpen className="size-4" aria-hidden="true" />
              浏览知识库
            </Link>
          )}
          {rated.length > 0 && <ShareResultButton kind="practice" id={sessionId} className="w-full" />}
        </>
      }
    />
  );
}

/** Wrong this session: graded wrong (or partly), or self-rated 不会. */
export const isWrongItem = (i: SessionItemView) => i.status === "rated" && (i.isCorrect === false || (i.isCorrect === null && i.rating === "again"));
