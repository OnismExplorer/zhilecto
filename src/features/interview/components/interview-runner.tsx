"use client";

import { ArrowRight, MessageCircleQuestion, Mic, Send, SkipForward, Square, Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { finishInterviewAction, interviewerStepAction, skipAnswerAction } from "../actions";
import type { Followup, FollowupFeedback, InterviewAnswer } from "../service";
import { RATING_LABEL } from "@/lib/review/scheduler";
import { recordingSupported, useRecorder } from "./use-recorder";
import { LIMITS } from "@/lib/validation/limits";

type Interview = { id: string; mode: "voice" | "text"; secondsPerQuestion: number | null; aiFollowups: boolean; answers: InterviewAnswer[] };

/** The AI interviewer's follow-ups on one answered question, until it is summed up. */
type Conversation = { answerId: string; prompt: string; followups: Followup[]; remark: string | null; feedback: FollowupFeedback | null };

const fmt = (s: number) => `${s < 0 ? "-" : ""}${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, "0")}`;

/** One question at a time. Answers are uploaded as they are submitted, so leaving keeps them. */
export function InterviewRunner({ interview }: { interview: Interview }) {
  const router = useRouter();
  const [answers, setAnswers] = useState(interview.answers);
  const current = answers.find((a) => a.status === "pending");
  const index = current ? answers.indexOf(current) : answers.length;
  const [text, setText] = useState("");
  const [shownAt, setShownAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const voice = interview.mode === "voice" && recordingSupported();
  const rec = useRecorder({ transcribe: true, onText: (t) => setText((prev) => (prev ? `${prev}${t}` : t)) });
  // Follow-ups: back on the page in the middle of one, the conversation picks up where it was.
  const [conv, setConv] = useState<Conversation | null>(() => {
    if (!interview.aiFollowups) return null;
    const open = interview.answers.find((a) => a.status === "answered" && !a.aiFeedback);
    return open ? { answerId: open.id, prompt: open.prompt, followups: open.followups, remark: null, feedback: null } : null;
  });
  const [thinking, setThinking] = useState(false);
  const resumed = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  /** One step of the interviewer: record the reply (text, or null to skip) and get what comes next. */
  async function step(c: Conversation, reply?: string | null) {
    setError(null);
    setThinking(true);
    const res = await callAction(() => interviewerStepAction(interview.id, c.answerId, reply));
    setThinking(false);
    if (!res.ok) {
      setError(`${res.message}（可以重试，或直接进入下一题）`);
      return;
    }
    setConv({ ...c, followups: res.data.followups, remark: res.data.remark, feedback: res.data.feedback });
    setText("");
    rec.reset();
  }
  useEffect(() => {
    if (conv && !resumed.current && !conv.feedback) {
      resumed.current = true;
      void step(conv);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const elapsed = Math.floor((now - shownAt) / 1000);
  const remaining = interview.secondsPerQuestion ? interview.secondsPerQuestion - elapsed : null;

  const next = (id: string, status: InterviewAnswer["status"]) => {
    setAnswers((list) => list.map((a) => (a.id === id ? { ...a, status } : a)));
    setText("");
    rec.reset();
    const t = Date.now();
    setShownAt(t);
    setNow(t);
  };

  async function submit() {
    if (!current) return;
    if (rec.state === "recording") rec.stop();
    else if (rec.state === "requesting") rec.cancel();
    setError(null);
    start(async () => {
      // Wait a tick for the recorder to flush its last chunk.
      await new Promise((r) => setTimeout(r, rec.state === "recording" ? 400 : 0));
      const body = new FormData();
      body.append("sessionId", interview.id);
      body.append("answerId", current.id);
      body.append("transcript", text);
      body.append("durationMs", String(rec.durationMs ?? elapsed * 1000));
      if (rec.blob) body.append("audio", rec.blob, "answer");
      const res = await fetch("/api/interview/answer", { method: "POST", body }).catch(() => null);
      const json = (await res?.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res?.ok) return setError(json?.message ?? "网络连接失败，回答没有保存。可以直接重试。");
      const answered = current;
      next(current.id, "answered");
      if (interview.aiFollowups) {
        resumed.current = true;
        const c = { answerId: answered.id, prompt: answered.prompt, followups: [], remark: null, feedback: null };
        setConv(c);
        await step(c);
      }
    });
  }

  if (conv) {
    const open = conv.followups.find((f) => f.status === "pending");
    return (
      <div className="pb-48">
        <p className="mb-4 flex items-center gap-2 text-sm text-ink-3">
          <MessageCircleQuestion className="size-4 text-pine" aria-hidden="true" />
          面试官追问
        </p>
        <div className="text-lead font-semibold leading-relaxed text-ink-2">
          <Markdown className="prose-question">{conv.prompt}</Markdown>
        </div>
        <ol className="mt-6 space-y-5" aria-live="polite">
          {conv.followups.map((f, i) => (
            <li key={i} className="space-y-3">
              {f.remark && <p className="text-sm text-ink-3">{f.remark}</p>}
              <div className="max-w-[46rem] rounded-2xl rounded-tl-md border border-pine/20 bg-pine-soft/60 px-4 py-3 text-body leading-relaxed text-ink shadow-soft">
                <span className="mb-1 block text-2xs font-medium tracking-wide text-pine">面试官 · 追问 {i + 1}</span>
                {f.status === "pending" ? <Typed text={f.prompt} /> : f.prompt}
              </div>
              {f.status !== "pending" && (
                <div className="ml-auto max-w-[40rem] rounded-2xl rounded-tr-md border border-line bg-surface px-4 py-3 text-body leading-relaxed whitespace-pre-wrap text-ink-2">
                  {f.status === "skipped" ? <span className="text-ink-3">（跳过）</span> : f.answer}
                </div>
              )}
            </li>
          ))}
          {thinking && (
            <li className="flex items-center gap-2 text-sm text-ink-3" role="status">
              <span className="zl-typing flex gap-1" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              面试官正在思考…
            </li>
          )}
        </ol>
        {conv.feedback && <FeedbackCard feedback={conv.feedback} />}
        {open && !thinking && (
          <div className="mt-6">
            {voice && (
              <div className="mb-3 flex flex-wrap items-center gap-3">
                {rec.state === "requesting" ? (
                  <>
                    <Button variant="secondary" loading disabled>
                      正在请求麦克风
                    </Button>
                    <Button variant="ghost" onClick={rec.cancel}>
                      取消
                    </Button>
                  </>
                ) : rec.state !== "recording" ? (
                  <Button variant="secondary" onClick={() => void rec.start()}>
                    <Mic className="size-4" aria-hidden="true" />
                    口述回答
                  </Button>
                ) : (
                  <Button variant="danger" onClick={rec.stop}>
                    <Square className="size-4 fill-current" aria-hidden="true" />
                    停止
                  </Button>
                )}
                <span className="text-xs text-ink-3">追问只保存识别出的文字</span>
              </div>
            )}
            <label className="sr-only" htmlFor="iv-follow">
              回答追问
            </label>
            <Textarea id="iv-follow" rows={5} maxLength={LIMITS.interviewAnswerMax} value={text} onChange={(e) => setText(e.target.value)} placeholder="接着回答面试官的追问" />
          </div>
        )}
        <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-20 border-t border-line bg-surface/95 backdrop-blur-md">
          <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
            {error && (
              <Alert tone="error" className="mb-3">
                {error}
              </Alert>
            )}
            {open ? (
              <div className="grid grid-cols-[auto_1fr] gap-3">
                <Button size="lg" variant="ghost" disabled={thinking} onClick={() => void step(conv, null)}>
                  <SkipForward className="size-4" aria-hidden="true" />
                  跳过追问
                </Button>
                <Button size="lg" variant="primary" loading={thinking} disabled={!text.trim() || rec.state === "recording"} onClick={() => void step(conv, text)}>
                  <Send className="size-4" aria-hidden="true" />
                  回答追问
                </Button>
              </div>
            ) : (
              <Button
                size="lg"
                variant="primary"
                className="w-full"
                disabled={thinking && !error}
                onClick={() => {
                  setConv(null);
                  setError(null);
                  const t = Date.now();
                  setShownAt(t);
                  setNow(t);
                }}
              >
                {current ? "下一题" : "完成"}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="space-y-5">
        <h1 className="text-title font-semibold tracking-tight">本场题目已处理</h1>
        <p className="text-ink-2">
          作答 {answers.filter((a) => a.status !== "skipped").length} 道 · 跳过 {answers.filter((a) => a.status === "skipped").length} 道
        </p>
        <p className="text-ink-3">结束面试后可以回放作答过的题，对照参考答案自评；跳过的题不计入。</p>
        <Button
          variant="primary"
          size="lg"
          loading={pending}
          onClick={() =>
            start(async () => {
              const res = await callAction(() => finishInterviewAction(interview.id));
              if (res.ok) router.refresh();
              else setError(res.message);
            })
          }
        >
          结束并回放
        </Button>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    );
  }

  return (
    <div className="pb-48">
      <div className="mb-6 flex items-center gap-3 text-sm text-ink-2">
        <span className="tabular font-medium">
          第 {index + 1} / {answers.length} 题
        </span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-2" aria-hidden="true">
          <span className="block h-full rounded-full bg-pine" style={{ width: `${(index / answers.length) * 100}%` }} />
        </span>
        <span className={`tabular inline-flex items-center gap-1 ${remaining !== null && remaining <= 0 ? "text-again" : ""}`} aria-live="off">
          <Timer className="size-4" aria-hidden="true" />
          {remaining !== null ? fmt(remaining) : fmt(elapsed)}
        </span>
      </div>
      <article key={current.id} className="animate-reveal">
        <Badge tone="pine">{current.topicName ?? "未分类"}</Badge>
        <div className="mt-3 text-xl font-semibold leading-[1.6] sm:text-2xl">
          <Markdown className="prose-question">{current.prompt}</Markdown>
        </div>
        {remaining !== null && remaining <= 0 && <p className="mt-3 text-sm text-again">时间到。可以继续说完，或提交进入下一题。</p>}
        {voice && (
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {rec.state === "requesting" ? (
              <>
                <Button variant="primary" loading disabled>
                  正在请求麦克风
                </Button>
                <Button variant="ghost" onClick={rec.cancel}>
                  取消
                </Button>
                <span role="status" className="basis-full text-xs text-ink-3">
                  请在浏览器提示中允许使用麦克风；一直没有反应的话，可以取消，直接在下方用文字作答。
                </span>
              </>
            ) : rec.state !== "recording" ? (
              <Button variant={rec.blob ? "secondary" : "primary"} onClick={() => void rec.start()}>
                <Mic className="size-4" aria-hidden="true" />
                {rec.blob ? "重新录音" : "开始录音"}
              </Button>
            ) : (
              <Button variant="danger" onClick={rec.stop}>
                <Square className="size-4 fill-current" aria-hidden="true" />
                停止录音 {rec.startedAt && <span className="tabular">{fmt(Math.floor((now - rec.startedAt) / 1000))}</span>}
              </Button>
            )}
            {rec.blob && rec.state !== "recording" && <span className="text-sm text-pine">已录制 {fmt(Math.round((rec.durationMs ?? 0) / 1000))}</span>}
            {!rec.speechAvailable && <span className="text-xs text-ink-3">这个浏览器不支持语音转文字，可在下方补充要点。</span>}
          </div>
        )}
        {rec.error && (
          <Alert tone="warning" className="mt-4">
            {rec.error}
          </Alert>
        )}
        {interview.mode === "voice" && !recordingSupported() && (
          <Alert tone="info" className="mt-4">
            这个浏览器不支持录音，请用文字作答。
          </Alert>
        )}
        <label className="mt-6 block text-sm font-medium text-ink-2" htmlFor="iv-text">
          {voice ? "文字稿（自动识别，可修改）" : "我的回答"}
        </label>
        <Textarea id="iv-text" className="mt-2" rows={7} maxLength={LIMITS.interviewAnswerMax} value={text} onChange={(e) => setText(e.target.value)} placeholder={voice ? "录音时识别出的文字会出现在这里" : "像面试时一样组织你的回答"} />
      </article>
      <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-20 border-t border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
          {error && (
            <Alert tone="error" className="mb-3">
              {error}
            </Alert>
          )}
          <div className="grid grid-cols-[auto_1fr] gap-3">
            <Button
              size="lg"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await callAction(() => skipAnswerAction(interview.id, current.id));
                  if (res.ok) next(current.id, "skipped");
                  else setError(res.message);
                })
              }
            >
              <SkipForward className="size-4" aria-hidden="true" />
              跳过
            </Button>
            <Button size="lg" variant="primary" loading={pending} disabled={!text.trim() && !rec.blob && rec.state !== "recording"} onClick={submit}>
              <Send className="size-4" aria-hidden="true" />
              {index + 1 < answers.length ? "提交，下一题" : "提交最后一题"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The interviewer's words appear as if typed (all at once with reduced motion). */
function Typed({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = setTimeout(() => setN(text.length), 0);
      return () => clearTimeout(t);
    }
    const id = setInterval(() => setN((v) => (v >= text.length ? (clearInterval(id), v) : v + 1)), 28);
    return () => clearInterval(id);
  }, [text]);
  return (
    <span>
      <span aria-hidden="true">{text.slice(0, n)}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** How the question went (AI), with the self-rating it suggests for later. */
export function FeedbackCard({ feedback }: { feedback: FollowupFeedback }) {
  return (
    <section className="mt-8 animate-reveal rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6" aria-label="本题表现">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-meta font-semibold tracking-wide text-pine">本题表现</h2>
        <span className="text-xs text-ink-3">建议自评：{RATING_LABEL[feedback.suggested]}</span>
      </div>
      <p className="mt-2 text-body leading-relaxed">{feedback.summary}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {feedback.strengths.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold text-good">做得好</h3>
            <ul className="space-y-1 text-sm leading-relaxed text-ink-2">
              {feedback.strengths.map((x, i) => (
                <li key={i}>· {x}</li>
              ))}
            </ul>
          </div>
        )}
        {feedback.gaps.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold text-hard">可以补上</h3>
            <ul className="space-y-1 text-sm leading-relaxed text-ink-2">
              {feedback.gaps.map((x, i) => (
                <li key={i}>· {x}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <p className="mt-4 text-2xs text-ink-3">由 AI 根据你的回答生成，结束面试后对照参考答案自评。</p>
    </section>
  );
}
