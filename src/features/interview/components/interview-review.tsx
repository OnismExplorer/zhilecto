"use client";

import { ChevronDown, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { FeedbackCard } from "./interview-runner";
import { RatingButtons } from "@/components/content/rating-buttons";
import { Badge, RatingBadge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import type { Rating } from "@/lib/review/scheduler";
import { deleteInterviewAction, rateAnswerAction } from "../actions";
import type { InterviewAnswer } from "../service";

type Interview = { id: string; title: string; answers: InterviewAnswer[] };

const fmt = (ms: number | null) => (ms === null ? "" : `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}`);

function AnswerCard({ a }: { a: InterviewAnswer }) {
  const [rating, setRating] = useState(a.rating);
  const [saving, setSaving] = useState<Rating | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRef, setShowRef] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  return (
    <li className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
        <span className="tabular font-medium text-ink-2">第 {a.position} 题</span>
        <Badge tone="pine">{a.topicName ?? "未分类"}</Badge>
        {a.status === "skipped" && <Badge tone="outline">已跳过</Badge>}
        {a.durationMs !== null && a.status === "answered" && <span>用时 {fmt(a.durationMs)}</span>}
      </div>
      <Link href={`/questions/${a.questionId}`} className="block text-lead font-semibold leading-relaxed hover:text-pine">
        {a.prompt.slice(0, 300)}
      </Link>
      {a.audioAttachmentId && <audio controls preload="metadata" className="mt-4 w-full" src={`/api/attachments/${a.audioAttachmentId}`} />}
      {a.transcript && <p className="mt-4 rounded-xl bg-paper-2/70 px-4 py-3 text-body leading-relaxed whitespace-pre-wrap text-ink-2">{a.transcript}</p>}
      {a.followups.length > 0 && (
        <ol className="mt-4 space-y-3 border-l-2 border-pine/20 pl-4" aria-label="追问">
          {a.followups.map((f, i) => (
            <li key={i} className="space-y-1.5">
              <p className="text-sm font-medium text-pine">追问 {i + 1}：{f.prompt}</p>
              <p className="text-sm leading-relaxed whitespace-pre-wrap text-ink-2">{f.status === "answered" ? f.answer : <span className="text-ink-3">（跳过）</span>}</p>
            </li>
          ))}
        </ol>
      )}
      {a.aiFeedback && <FeedbackCard feedback={a.aiFeedback} />}
      <button type="button" onClick={() => setShowRef((s) => !s)} className="mt-4 inline-flex items-center gap-1 text-sm text-pine" aria-expanded={showRef}>
        {showRef ? "收起参考答案" : "对照参考答案"}
        <ChevronDown className={`size-4 transition-transform ${showRef ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {showRef && (
        <div className="mt-3 space-y-4 animate-reveal">
          {a.keyPointsMd.trim() && (
            <div className="rounded-xl border border-pine/15 p-4">
              <Markdown>{a.keyPointsMd}</Markdown>
            </div>
          )}
          <div className="rounded-xl border border-line p-4">
            <Markdown>{a.answerMd}</Markdown>
          </div>
        </div>
      )}
      <div className="mt-5 border-t border-line pt-4">
        {rating ? (
          <p className="flex items-center gap-2 text-sm text-ink-3">
            已自评 <RatingBadge rating={rating} /> · 已计入这道题的复习安排
          </p>
        ) : (
          <>
            <p className="mb-2 text-xs text-ink-3">听完回放、对照要点后，诚实地评估这次回答</p>
            <RatingButtons
              shortcuts={false}
              suggested={a.aiFeedback?.suggested ?? null}
              saving={saving}
              onRate={async (r) => {
                setSaving(r);
                setError(null);
                const res = await callAction(() => rateAnswerAction({ answerId: a.id, rating: r, requestId: requestId.current }));
                setSaving(null);
                if (res.ok) setRating(res.data.rating);
                else setError(res.message);
              }}
            />
            {error && <p className="mt-2 text-sm text-again">{error}</p>}
          </>
        )}
      </div>
    </li>
  );
}

export function InterviewReview({ interview }: { interview: Interview }) {
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, start] = useTransition();
  const answered = interview.answers.filter((a) => a.status === "answered").length;
  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-title font-semibold tracking-tight">回放与自评</h1>
        <p className="mt-2 text-ink-3">
          作答 {answered} / {interview.answers.length} 题。自评与平时练习一样会安排下一次复习。
        </p>
      </div>
      <ol className="space-y-4">
        {interview.answers.map((a) => (
          <AnswerCard key={a.id} a={a} />
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Link href="/interview" className={buttonClass("secondary")}>
          返回模拟面试
        </Link>
        <Button
          variant="danger"
          loading={pending}
          onClick={async () => {
            if (!(await confirm({ title: "删除这场面试？", description: "面试记录和录音会被删除，题目和已计入的自评不受影响。", confirmText: "删除", tone: "danger" }))) return;
            start(async () => {
              const res = await callAction(() => deleteInterviewAction(interview.id));
              if (res.ok) router.push("/interview");
            });
          }}
        >
          <Trash2 className="size-4" aria-hidden="true" />
          删除记录与录音
        </Button>
      </div>
    </div>
  );
}
