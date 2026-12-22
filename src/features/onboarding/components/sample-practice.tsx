"use client";

import { ArrowRight, Eye, FileUp, PenLine, RotateCcw, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Markdown } from "@/components/markdown";
import { RatingButtons } from "@/components/content/rating-buttons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { controlClass } from "@/components/ui/control";
import { describeInterval, RATING_LABEL, type Rating } from "@/lib/review/scheduler";
import { describeDue } from "@/lib/time";
import { SAMPLE_QUESTION as Q } from "../sample";

type Stage = { step: "answer" } | { step: "reveal" } | { step: "done"; rating: Rating; at: Date };

/**
 * One sample question through the real practice steps, entirely in the browser: nothing is
 * saved, so the library, the schedule and today's goal are untouched. The end says what the
 * rating would have done to a question of one's own, then where one's own questions come from.
 */
export function SamplePractice({ previews, timezone }: { previews: Record<Rating, number>; timezone: string }) {
  const [stage, setStage] = useState<Stage>({ step: "answer" });
  const [draft, setDraft] = useState("");

  if (stage.step === "done") {
    const due = new Date(stage.at.getTime() + previews[stage.rating] * 1000);
    return (
      <section className="animate-reveal space-y-6" aria-labelledby="sample-done">
        <div>
          <p className="text-meta font-medium text-pine">示例题做完了</p>
          <h1 id="sample-done" className="mt-1 text-title font-semibold tracking-tight">
            你选了「{RATING_LABEL[stage.rating]}」
          </h1>
          <p className="mt-2 leading-relaxed text-ink-2">
            如果这是你自己的题，它会在 <strong className="font-semibold text-ink">{describeInterval(previews[stage.rating])}后</strong>（{describeDue(due, stage.at, timezone)}）
            回到「今日 → 按计划复习」。答得越熟，间隔越长；选「不会」的题当天就会再出现。
          </p>
          <p className="mt-2 text-sm text-ink-3">这道示例题没有保存：你的题库、复习计划和今日目标都没有变化。</p>
          <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={() => setStage({ step: "reveal" })}>
            <Undo2 className="size-4" aria-hidden="true" />
            换一个自评
          </Button>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-medium text-ink-3">接下来，放进你自己的题</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            <li>
              <Link href="/questions/new" className="zl-press flex h-full flex-col gap-1 rounded-2xl border border-line bg-surface p-4 shadow-soft hover:border-line-strong">
                <span className="flex items-center gap-2 font-medium">
                  <PenLine className="size-4 text-pine" aria-hidden="true" />
                  新增一道题
                </span>
                <span className="text-sm text-ink-3">把面经里的题和你的总结一题一题录进来。</span>
              </Link>
            </li>
            <li>
              <Link href="/manage/import" className="zl-press flex h-full flex-col gap-1 rounded-2xl border border-line bg-surface p-4 shadow-soft hover:border-line-strong">
                <span className="flex items-center gap-2 font-medium">
                  <FileUp className="size-4 text-pine" aria-hidden="true" />
                  批量导入
                </span>
                <span className="text-sm text-ink-3">下载模板、填好后上传，预览确认再导入。也支持 Excel、Anki 和 Markdown。</span>
              </Link>
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link href="/today" className={buttonClass("primary")}>
            回到今日
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft("");
              setStage({ step: "answer" });
            }}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            再试一次
          </Button>
        </div>
      </section>
    );
  }

  const revealed = stage.step === "reveal";
  return (
    <>
      <article className="animate-reveal pb-48">
        <div className="mb-4 flex flex-wrap gap-2">
          <Badge tone="pine">{Q.topic}</Badge>
          <Badge tone="outline">示例题 · 不会保存</Badge>
        </div>
        <div className="text-xl font-semibold leading-[1.6] sm:text-2xl">
          <Markdown className="prose-question">{Q.prompt}</Markdown>
        </div>
        <p className="mt-3 text-sm text-ink-3">练习的节奏：先试着答，再看要点，最后按自己答得怎么样自评。</p>
        <label className="mt-6 block">
          <span className="mb-2 block text-sm font-medium text-ink-2">先试着回答（可选，只留在这一页）</span>
          <textarea
            className={`${controlClass} min-h-28 resize-y py-3`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="写几个关键词也可以，或者在心里过一遍"
          />
        </label>
        {revealed && (
          <section className="mt-8 space-y-5 animate-reveal" aria-label="答案">
            <div className="rounded-2xl border border-pine/15 bg-surface p-5 shadow-soft">
              <h2 className="mb-3 text-meta font-semibold tracking-wide text-pine">核心要点</h2>
              <Markdown>{Q.keyPointsMd}</Markdown>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
              <h2 className="mb-3 text-meta font-semibold tracking-wide text-ink-3">完整解析</h2>
              <Markdown>{Q.answerMd}</Markdown>
            </div>
            <div className="rounded-2xl border border-hard/15 bg-hard-soft/60 p-5">
              <h2 className="mb-3 text-meta font-semibold tracking-wide text-hard">易错提醒</h2>
              <Markdown>{Q.pitfallsMd}</Markdown>
            </div>
          </section>
        )}
      </article>
      <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur-md print:hidden">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
          {revealed ? (
            <>
              <p className="mb-2 text-center text-xs text-ink-3">对照要点，你答得怎么样？按钮上是正式练习时的复习间隔（示例题本身不会安排复习）</p>
              <RatingButtons onRate={(rating) => setStage({ step: "done", rating, at: new Date() })} previews={previews} />
            </>
          ) : (
            <Button variant="primary" size="lg" className="w-full" onClick={() => setStage({ step: "reveal" })}>
              <Eye className="size-[18px]" aria-hidden="true" />
              查看要点
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
