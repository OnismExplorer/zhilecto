"use client";

import { Flag, RotateCcw, Send, SkipForward } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Textarea } from "@/components/ui/field";
import { DictateControls, Exchange, InterviewerThinking } from "@/features/interview/components/conversation";
import { recordingSupported, useRecorder } from "@/features/interview/components/use-recorder";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";
import { finishTalkAction, talkStepAction } from "../actions";
import { answered, type Turn } from "../shared";

/**
 * The conversation: the interviewer's question, the reply, the next question. Every reply is
 * stored before the next question is asked, so it can be left and taken up again.
 */
export function TalkRunner({ id, depth, turns: initial }: { id: string; depth: number; turns: Turn[] }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [turns, setTurns] = useState(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"thinking" | "finishing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // What to do again after a failure.
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const began = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const voice = useSyncExternalStore(
    () => () => {},
    () => recordingSupported(),
    () => false,
  );
  const rec = useRecorder({ transcribe: true, onText: (t) => setText((prev) => (prev ? `${prev}${t}` : t)) });
  const open = turns.findIndex((t) => t.status === "pending");

  async function finish() {
    setBusy("finishing");
    setError(null);
    const res = await callAction(() => finishTalkAction(id));
    if (res.ok) return router.refresh();
    setBusy(null);
    setError(res.message);
    setRetry(() => finish);
  }

  async function step(reply?: { n: number; text: string | null }) {
    if (rec.state === "recording") rec.stop();
    setBusy("thinking");
    setError(null);
    // The reply shows at once; it comes back into the field when it could not be stored.
    const before = turns;
    if (reply) {
      setTurns(turns.map((t, i) => (i === reply.n ? { ...t, answer: reply.text ?? "", status: reply.text ? "answered" : "skipped" } : t)));
      setText("");
      rec.reset();
    }
    const res = await callAction(() => talkStepAction(id, reply));
    if (!res.ok) {
      setBusy(null);
      setError(res.message);
      // Storing a reply twice keeps the first, so the same step can simply be taken again.
      setRetry(() => () => {
        setTurns(before);
        void step(reply);
      });
      return;
    }
    setTurns(res.data);
    if (res.data.length >= depth && res.data.every((t) => t.status !== "pending")) return finish();
    setBusy(null);
  }

  useEffect(() => {
    if (began.current || open >= 0) return;
    began.current = true;
    void step();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (turns.length > 1 || busy) end.current?.scrollIntoView({ block: "end", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [turns.length, busy]);

  const done = answered(turns);
  return (
    <div className={open >= 0 && !busy ? "pb-72" : "pb-48"}>
      <div className="mb-6 flex items-center gap-3 text-sm text-ink-2">
        <span className="tabular font-medium">
          第 {Math.min(depth, Math.max(1, turns.length))} / {depth} 问
        </span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
          <span className="block h-full rounded-full bg-pine transition-[width] duration-500" style={{ width: `${(turns.filter((t) => t.status !== "pending").length / depth) * 100}%` }} />
        </span>
        <Button
          size="sm"
          variant="ghost"
          disabled={!!busy}
          onClick={async () => {
            if (await confirm({ title: "现在结束？", description: done ? `已经回答了 ${done} 个问题，会根据它们给出总结。` : "还没有回答过问题，不会有总结。", confirmText: "结束" })) void finish();
          }}
        >
          <Flag className="size-4" aria-hidden="true" />
          结束
        </Button>
      </div>
      <ol className="space-y-5" aria-live="polite">
        {turns.map((t, i) => (
          <Exchange key={i} label={t.dig ? "追问" : `第 ${i + 1} 问`} remark={t.remark} question={t.prompt} live={t.status === "pending"} reply={t.status === "pending" ? undefined : { text: t.answer, skipped: t.status === "skipped" }} />
        ))}
        {busy === "thinking" && <InterviewerThinking />}
        {busy === "finishing" && (
          <li role="status" className="text-sm text-ink-3">
            正在写这场面试的总结，要十几秒…
          </li>
        )}
      </ol>
      <div ref={end} className={open >= 0 && !busy ? "scroll-mb-72" : "scroll-mb-32"} />
      {(error || (open >= 0 && !busy)) && (
        <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur-md print:hidden">
          <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
            {error ? (
              <Alert
                tone="error"
                actions={
                  <Button size="sm" onClick={() => (setError(null), retry?.())}>
                    <RotateCcw className="size-4" aria-hidden="true" />
                    重试
                  </Button>
                }
              >
                {error}
              </Alert>
            ) : (
              <>
                {rec.error && (
                  <Alert tone="warning" className="mb-3">
                    {rec.error}
                  </Alert>
                )}
                {voice && rec.speechAvailable && <DictateControls rec={rec} note="只保存识别出的文字" />}
                <label className="sr-only" htmlFor="talk-answer">
                  我的回答
                </label>
                <Textarea
                  id="talk-answer"
                  rows={3}
                  maxLength={LIMITS.interviewAnswerMax}
                  value={text}
                  showCount={false}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing || !text.trim()) return;
                    e.preventDefault();
                    void step({ n: open, text });
                  }}
                  placeholder="像当面说话那样回答，越具体越好"
                />
                <div className="mt-3 grid grid-cols-[auto_1fr] gap-3">
                  <Button size="lg" variant="ghost" onClick={() => void step({ n: open, text: null })}>
                    <SkipForward className="size-4" aria-hidden="true" />
                    跳过
                  </Button>
                  <Button size="lg" variant="primary" disabled={!text.trim() || rec.state === "recording"} onClick={() => void step({ n: open, text })}>
                    <Send className="size-4" aria-hidden="true" />
                    回答
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
