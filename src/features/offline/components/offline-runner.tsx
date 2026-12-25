"use client";

import { ArrowRight, Eye, Send, X } from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/components/markdown";
import { RatingButtons } from "@/components/content/rating-buttons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RATING_LABEL, type Rating } from "@/lib/review/scheduler";
import { queueRating, savePack, type StoredPack } from "@/lib/offline/store";
import { AnswerKeyView } from "@/components/content/answer-key-view";
import { AnswerInput, answerShape, emptyResponse } from "@/components/content/answer-input";
import { gradeResponse, isAnswered, isObjective, suggestedRating, TYPE_LABEL, type Grade, type Response, repeatsBoard } from "@/lib/question-types";
import { AnswerFeedback } from "@/components/content/answer-feedback";

/**
 * Practice from a downloaded pack. Ratings are written to the device queue first (with the
 * time they were made); nothing here needs the network.
 */
export function OfflineRunner({ pack: initial, userId, onExit }: { pack: StoredPack; userId: string; onExit: () => void }) {
  const [pack, setPack] = useState(initial);
  const [revealed, setRevealed] = useState(false);
  const [response, setResponse] = useState<Response | null>(null);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remaining = pack.questions.filter((q) => !pack.done?.[q.id]);
  const current = remaining[0];
  const doneCount = pack.questions.length - remaining.length;

  async function rate(rating: Rating) {
    if (!current) return;
    const expected = pack.versions?.[current.id] ?? current.stateVersion;
    const next: StoredPack = {
      ...pack,
      done: { ...pack.done, [current.id]: rating },
      versions: { ...pack.versions, [current.id]: expected + 1 },
    };
    try {
      await queueRating({
        requestId: crypto.randomUUID(),
        userId,
        packId: pack.packId,
        questionId: current.id,
        rating,
        reviewedAt: new Date().toISOString(),
        expectedStateVersion: expected,
        status: "pending",
        prompt: current.prompt.slice(0, 120),
      });
      await savePack(next);
    } catch {
      return setError("无法写入这台设备的存储（可能空间不足或处于隐私模式），这次自评没有保存。");
    }
    setError(null);
    setPack(next);
    setRevealed(false);
    setResponse(null);
    setGrade(null);
  }

  // Objective questions are graded on the device (the pack carries the owner's own answer keys).
  const objective = current ? isObjective(current.type ?? "essay") : false;
  const instant = current?.type === "single" || current?.type === "judge";
  // 排序题: the order on screen is already an answer.
  const shown = current ? (response ?? (current.type === "ordering" ? emptyResponse(answerShape(current.type, current.options, current.answerKey)) : null)) : null;
  function check(r: Response | null = shown) {
    if (!current) return;
    setGrade(gradeResponse(current.type, current.answerKey, r));
    setRevealed(true);
  }

  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/90 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <Button variant="ghost" size="sm" className="-ml-2 h-11 px-2.5" onClick={onExit} aria-label="退出练习">
            <X className="size-5" aria-hidden="true" />
          </Button>
          <div
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-wash-3"
            role="progressbar"
            aria-label="题包进度"
            aria-valuemin={0}
            aria-valuemax={pack.questions.length}
            aria-valuenow={doneCount}
          >
            <div className="h-full rounded-full bg-pine transition-[width]" style={{ width: `${(doneCount / pack.questions.length) * 100}%` }} />
          </div>
          <span className="tabular text-sm text-ink-2">
            {Math.min(doneCount + 1, pack.questions.length)} / {pack.questions.length}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pt-6 pb-48 sm:px-6 sm:pt-10">
        {!current ? (
          <div className="space-y-5">
            <h1 className="text-title font-semibold tracking-tight">这个题包已经练完</h1>
            <p className="text-ink-3">
              {Object.values(pack.done ?? {}).length} 条自评保存在这台设备上，联网后会自动同步。
              {(["again", "hard", "good"] as const).map((r) => ` ${RATING_LABEL[r]} ${Object.values(pack.done ?? {}).filter((x) => x === r).length}`).join(" ·")}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button variant="primary" onClick={onExit}>
                返回题包列表
              </Button>
              <Button
                variant="ghost"
                onClick={async () => {
                  const next = { ...pack, done: {} };
                  await savePack(next);
                  setPack(next);
                }}
              >
                再练一遍
              </Button>
            </div>
          </div>
        ) : (
          <article key={current.id} className="animate-reveal">
            <div className="mb-4 flex flex-wrap gap-2">
              <Badge tone="pine">{current.topicName ?? "未分类"}</Badge>
              {current.type && current.type !== "essay" && <Badge tone="outline">{TYPE_LABEL[current.type]}</Badge>}
              {current.isNew && <Badge>新题</Badge>}
            </div>
            <div className="text-xl font-semibold leading-[1.6] sm:text-2xl">
              <Markdown className="prose-question">{current.prompt}</Markdown>
            </div>
            {objective && (
              <div className="mt-6">
                <AnswerInput
                  question={answerShape(current.type, current.options, current.answerKey, current.authoredOrder)}
                  value={shown}
                  onChange={(r) => {
                    setResponse(r);
                    // Single choice and true / false: choosing is answering.
                    if (instant) check(r);
                  }}
                  reveal={revealed ? { key: current.answerKey, celebrate: !!grade } : undefined}
                  idPrefix={`off-${current.id}`}
                />
              </div>
            )}
            {grade && <AnswerFeedback correct={grade.correct} score={grade.score} seed={current.id} />}
            {revealed && (
              <section className="mt-8 space-y-5 animate-reveal">
                {current.keyPointsMd.trim() && (
                  <div className="rounded-2xl border border-pine/15 bg-surface p-5 shadow-soft">
                    <h2 className="mb-3 text-meta font-semibold tracking-wide text-pine">核心要点</h2>
                    <Markdown>{current.keyPointsMd}</Markdown>
                  </div>
                )}
                {current.type === "design" && <AnswerKeyView type="design" options={null} answerKey={current.answerKey} />}
                {!repeatsBoard(current) && (
                  <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
                    <h2 className="mb-3 text-meta font-semibold tracking-wide text-ink-3">完整解析</h2>
                    <Markdown>{current.answerMd}</Markdown>
                  </div>
                )}
                {current.pitfallsMd.trim() && (
                  <div className="rounded-2xl border border-hard/15 bg-hard-soft/60 p-5">
                    <h2 className="mb-3 text-meta font-semibold tracking-wide text-hard">易错提醒</h2>
                    <Markdown>{current.pitfallsMd}</Markdown>
                  </div>
                )}
              </section>
            )}
          </article>
        )}
      </main>
      {current && (
        <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-20 border-t border-line bg-surface/95 backdrop-blur-md">
          <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
            {error && <p className="mb-2 text-sm text-again" role="alert">{error}</p>}
            {!revealed ? (
              objective && instant ? (
                <p className="py-3 text-center text-sm text-ink-3">{current.type === "judge" ? "选择「正确」或「错误」即提交" : "点选一个选项即提交"}</p>
              ) : objective ? (
                <Button variant="primary" size="lg" className="w-full" onClick={() => check()} disabled={!isAnswered(shown)}>
                  <Send className="size-[18px]" aria-hidden="true" />
                  提交答案
                </Button>
              ) : (
                <Button variant="primary" size="lg" className="w-full" onClick={() => setRevealed(true)}>
                  <Eye className="size-[18px]" aria-hidden="true" />
                  查看要点
                </Button>
              )
            ) : objective && grade && suggestedRating(grade) ? (
              // Objective answers are rated by their grade, as in online practice.
              <>
                <p className="mb-2 text-center text-xs text-ink-3">按作答结果记为「{RATING_LABEL[suggestedRating(grade)!]}」· 先保存在本机，联网后同步</p>
                <Button variant="primary" size="lg" className="w-full" onClick={() => void rate(suggestedRating(grade)!)}>
                  下一题
                  <ArrowRight className="size-[18px]" aria-hidden="true" />
                </Button>
              </>
            ) : (
              <>
                <p className="mb-2 text-center text-xs text-ink-3">自评先保存在本机，联网后同步</p>
                <RatingButtons onRate={rate} shortcuts={false} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
