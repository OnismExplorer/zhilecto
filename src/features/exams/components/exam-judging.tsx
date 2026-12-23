"use client";

import { Gavel, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { progressText } from "@/lib/judge/client";
import { callAction } from "@/lib/result";
import { examJudgingAction, judgeExamAction } from "../actions";
import type { ExamJudging } from "../service";

const POLL_MS = 2000;

/** How far, as a share: the answers done, and the cases of the one at hand. */
const share = (p: ExamJudging) => Math.min(1, (p.answer - 1 + (p.total ? Math.min(p.done, p.total) / p.total : 0)) / Math.max(1, p.answers));

/**
 * What the judge service is doing with a submitted exam: its progress while it is at work (the page
 * may be closed meanwhile), or an offer to judge the answers that were left without a grade.
 */
export function ExamJudgingNotice({ examId, judging, judgeable }: { examId: string; judging: ExamJudging | null; judgeable: number }) {
  const router = useRouter();
  const [polled, setPolled] = useState<{ from: ExamJudging | null; now: ExamJudging | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, start] = useTransition();
  // What a poll said holds until the page itself brings something newer.
  const now = polled && polled.from === judging ? polled.now : judging;
  const running = !!now && !now.stopped;
  const answer = useRef(now?.answer);

  useEffect(() => {
    if (!judging || judging.stopped) return;
    let timer: ReturnType<typeof setTimeout>, gone = false;
    const poll = async () => {
      const res = document.visibilityState === "visible" ? await callAction(() => examJudgingAction(examId)) : null;
      if (gone) return;
      if (res?.ok) {
        // Done, or on to the next answer: the page shows the new grades.
        const refresh = !res.data || res.data.stopped || res.data.answer !== answer.current;
        answer.current = res.data?.answer;
        setPolled({ from: judging, now: res.data });
        if (refresh) router.refresh();
        if (!res.data || res.data.stopped) return;
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, 600);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [examId, judging, router]);

  if (running) {
    const pct = Math.round(share(now) * 100);
    return (
      <div className="mt-4 rounded-2xl border border-pine/20 bg-pine-soft/60 px-4 py-3.5 text-left" role="status">
        <p className="flex items-center gap-2 text-sm font-medium text-pine">
          <Gavel className="size-4 shrink-0" aria-hidden="true" />
          <span className="tabular min-w-0">{progressText(now, "评测编程题")}</span>
        </p>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-wash-3" role="progressbar" aria-label="判题进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full rounded-full bg-pine transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ width: `${Math.max(pct, 3)}%` }} />
        </div>
        <p className="mt-2 text-xs text-ink-3">已经交卷了，可以关掉页面去做别的，判完会通知你。</p>
      </div>
    );
  }
  if (!judgeable) return null;
  return (
    <Alert
      tone={now?.stopped ? "warning" : "info"}
      className="mt-4 text-left"
      title={now?.stopped ? "判题中断了" : `${judgeable} 道编程题还没有评测`}
      actions={
        <Button
          size="sm"
          loading={starting}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await callAction(() => judgeExamAction(examId));
              if (res.ok) router.refresh();
              else setError(res.message);
            })
          }
        >
          {!starting && <RotateCcw className="size-3.5" aria-hidden="true" />}
          {now?.stopped ? "重新判题" : "现在评测"}
        </Button>
      }
    >
      {error ?? "可以用判题服务评测，也可以在下面对照参考答案自评。"}
    </Alert>
  );
}
