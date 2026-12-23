"use client";

import { CodingStatement } from "@/components/content/coding-statement";
import { useStepDirection } from "@/components/ui/swap";
import { ToggleChip } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { clsx } from "clsx";
import { AlarmClock, ArrowLeft, ArrowRight, Check, CirclePause, CloudOff, Flag, LayoutGrid, Send, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { AnswerInput, type AnswerQuestion } from "@/components/content/answer-input";
import type { JudgeSetup } from "@/components/code/coding-workbench";
import { CountdownDisplay, formatDuration, useCountdown } from "@/components/content/timer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useUser } from "@/components/shell/user-context";
import { clearDraft, draftKey, readDraft, writeDraft } from "@/lib/drafts";
import { isAnswered, optionLetter, TYPE_LABEL, type Response } from "@/lib/question-types";
import { callJudge, progressText } from "@/lib/judge/client";
import { callAction } from "@/lib/result";
import { DIFFICULTY_LABEL } from "@/lib/validation/schemas";
import { examBrowserAnswersAction, examBrowserCasesAction, saveExamAnswerAction } from "../actions";
import type { BrowserJudged } from "../service";
import type { CodingLanguage } from "@/lib/question-types";
import type { ExamQuestionView } from "../service";
import { scrollArea } from "@/components/ui/scroll-area";
import { noteStudy } from "@/features/rewards/signal";

type Props = {
  exam: { id: string; title: string; startedAt: Date; deadlineAt: Date | null; now: Date; paused: boolean; items: ExamQuestionView[] };
  /** How coding answers can be run (public samples only during the exam). */
  judge?: JudgeSetup;
};

/**
 * Coding answers whose language the judge service does not run (or SQL, always) are judged here,
 * on every test case, as the exam is submitted. A run that fails leaves the answer to a
 * self-rating on the result page.
 */
async function judgeInBrowser(examId: string, items: ExamQuestionView[], responses: Record<string, Response | null>, progress: (text: string | null) => void): Promise<BrowserJudged[]> {
  const res = await callAction(() => examBrowserAnswersAction(examId));
  if (!res.ok || !res.data.length) return [];
  const { runInBrowser, summarize } = await import("@/components/code/browser-runner");
  const out: BrowserJudged[] = [];
  for (const [n, itemId] of res.data.entries()) {
    const item = items.find((i) => i.id === itemId);
    const r = responses[itemId];
    if (!item?.coding || r?.kind !== "code") continue;
    const which = { answer: n + 1, answers: res.data.length };
    progress(progressText({ done: 0, total: 0, ...which }));
    try {
      const loaded = await callAction(() => examBrowserCasesAction(examId, itemId));
      if (!loaded.ok || !loaded.data.length) continue;
      const cases = loaded.data;
      const runs = await runInBrowser((r.language ?? item.coding.language) as CodingLanguage, r.code, cases, {
        timeLimitMs: item.coding.timeLimitMs,
        comparison: item.coding.comparison,
        checker: item.coding.checker,
        style: item.coding.style,
        sqlOrdered: item.coding.sqlOrdered,
        onProgress: (done) => progress(progressText({ done, total: cases.length, ...which })),
      });
      const samples = item.coding.samples?.length ?? 0;
      const failed = runs.findIndex((x, i) => i < samples && x.verdict !== "AC");
      out.push({ itemId, ...summarize(runs), ...(failed >= 0 ? { sample: { index: failed, verdict: runs[failed].verdict, actual: runs[failed].stdout, message: runs[failed].message } } : {}) });
    } catch {
      /* left for the self-rating */
    }
  }
  return out;
}

type Backup = { responses: Record<string, Response | null>; flagged: Record<string, boolean> };
type SaveState = "idle" | "saving" | "saved" | "error";

/** Elapsed time since the start on the server clock (exams without a time limit). */
function useElapsed(startedAt: Date, serverNow: Date, paused: boolean) {
  const [ms, setMs] = useState(serverNow.getTime() - startedAt.getTime());
  useEffect(() => {
    if (paused) return;
    const offset = serverNow.getTime() - Date.now();
    const id = setInterval(() => setMs(Date.now() + offset - startedAt.getTime()), 1000);
    return () => clearInterval(id);
  }, [startedAt, serverNow, paused]);
  return paused ? serverNow.getTime() - startedAt.getTime() : ms;
}

function ElapsedBadge({ startedAt, now, paused }: { startedAt: Date; now: Date; paused: boolean }) {
  const ms = useElapsed(startedAt, now, paused);
  return (
    <span className="tabular inline-flex h-9 items-center gap-1.5 rounded-full bg-paper-2 px-3 text-body font-medium" aria-label={`已用时 ${formatDuration(ms)}`}>
      <AlarmClock className="size-4" aria-hidden="true" />
      {formatDuration(ms)}
    </span>
  );
}

/**
 * Answering an exam: no feedback until submission. Every change is saved to the server
 * (debounced for typing) and mirrored on the device, so a reload or a dropped connection
 * loses nothing. The server enforces the deadline; this page only displays it.
 */
export function ExamRunner({ exam, judge }: Props) {
  const router = useRouter();
  const user = useUser();
  const backupKey = draftKey(user.id, `exam:${exam.id}`);
  const items = exam.items;
  const [index, setIndex] = useState(0);
  const stepDir = useStepDirection(index);
  const [responses, setResponses] = useState<Record<string, Response | null>>(() => Object.fromEntries(items.map((i) => [i.id, i.response])));
  const [flagged, setFlagged] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((i) => [i.id, i.flagged])));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [timeUp, setTimeUp] = useState(false);
  const [warned, setWarned] = useState(false);
  const [toast, setToast] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [judging, setJudging] = useState<string | null>(null);
  const responsesRef = useRef(responses);
  useEffect(() => {
    responsesRef.current = responses;
  }, [responses]);
  const [popped, setPopped] = useState({ id: "", n: 0 });
  const [cheer, setCheer] = useState<{ text: string; n: number } | null>(null);
  useEffect(() => {
    if (!cheer) return;
    const t = setTimeout(() => setCheer(null), 3200);
    return () => clearTimeout(t);
  }, [cheer]);
  const [submitting, startSubmit] = useTransition();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const queued = useRef(new Map<string, { response?: Response | null; flagged?: boolean }>());
  const inflight = useRef(new Set<Promise<unknown>>());
  const closed = useRef(false);

  useEffect(() => {
    writeDraft<Backup>(backupKey, { responses, flagged });
  }, [backupKey, responses, flagged]);

  const send = useCallback(
    (itemId: string) => {
      const patch = queued.current.get(itemId);
      if (!patch || closed.current) return;
      queued.current.delete(itemId);
      setSaveState("saving");
      const p = callAction(() => saveExamAnswerAction({ examId: exam.id, itemId, ...patch })).then((res) => {
        if (res.ok) setSaveState(queued.current.size ? "saving" : "saved");
        else if (res.code === "CONFLICT" && res.reason === "EXAM_CLOSED") {
          closed.current = true;
          router.refresh();
        } else {
          // Keep it queued for the next attempt (or the submission).
          queued.current.set(itemId, { ...patch, ...queued.current.get(itemId) });
          setSaveState("error");
        }
      });
      inflight.current.add(p);
      p.finally(() => inflight.current.delete(p));
    },
    [exam.id, router],
  );

  const schedule = useCallback(
    (itemId: string, patch: { response?: Response | null; flagged?: boolean }, delay: number) => {
      queued.current.set(itemId, { ...queued.current.get(itemId), ...patch });
      clearTimeout(timers.current.get(itemId));
      timers.current.set(itemId, setTimeout(() => send(itemId), delay));
    },
    [send],
  );

  const flush = useCallback(async () => {
    for (const [id, t] of timers.current) {
      clearTimeout(t);
      send(id);
    }
    timers.current.clear();
    await Promise.allSettled([...inflight.current]);
  }, [send]);

  // Restore answers kept on this device that never reached the server (e.g. offline).
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    const b = readDraft<Backup>(backupKey)?.value;
    if (!b) return;
    const t = setTimeout(() => {
      restored.current = true;
      for (const it of items) {
        const local = b.responses[it.id];
        if (!it.response && local && isAnswered(local)) {
          setResponses((r) => ({ ...r, [it.id]: local }));
          schedule(it.id, { response: local }, 0);
        }
      }
    }, 0);
    return () => clearTimeout(t);
  }, [backupKey, items, schedule]);

  const submit = useCallback(
    (auto: boolean) => {
      setSubmitError(null);
      startSubmit(async () => {
        await flush();
        const judged = await judgeInBrowser(exam.id, items, responsesRef.current, setJudging);
        setJudging(null);
        // The judge service grades the rest of the coding answers now, and says how far it is.
        const res = await callJudge("exam-submit", { examId: exam.id, timeUp: auto, judged }, { onProgress: (p) => setJudging(progressText(p)) });
        setJudging(null);
        if (res.ok || (res.code === "CONFLICT" && res.reason === "EXAM_CLOSED")) {
          closed.current = true;
          clearDraft(backupKey);
          noteStudy();
          router.refresh();
        } else {
          // Time went by during maintenance: it comes back, and answering goes on.
          if (res.code === "MAINTENANCE") setTimeUp(false);
          setSubmitError(res.message);
        }
      });
    },
    [backupKey, exam.id, flush, items, router],
  );

  const remaining = useCountdown(exam.deadlineAt, exam.now, () => {
    setTimeUp(true);
    submit(true);
  }, exam.paused);

  // One-minute warning (once).
  useEffect(() => {
    if (remaining === null || warned || remaining > 60_000 || remaining === 0) return;
    const t = setTimeout(() => {
      setWarned(true);
      setToast(true);
    }, 0);
    const hide = setTimeout(() => setToast(false), 6000);
    return () => {
      clearTimeout(t);
      clearTimeout(hide);
    };
  }, [remaining, warned]);

  // Retry failed saves when the connection returns.
  useEffect(() => {
    const retry = () => [...queued.current.keys()].forEach((id) => send(id));
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [send]);
  // Answers given while the site was under maintenance are sent once it is over.
  useEffect(() => {
    if (exam.paused) return;
    const t = setTimeout(() => {
      setSubmitError(null);
      for (const id of [...queued.current.keys()]) send(id);
    }, 0);
    return () => clearTimeout(t);
  }, [exam.paused, send]);

  const current = items[index];
  const answeredCount = items.filter((i) => isAnswered(responses[i.id])).length;
  const unanswered = items.length - answeredCount;
  // Open questions are scored only once rated by oneself (after submitting): said before submitting.
  const essayCount = items.filter((i) => i.type === "essay").length;
  const codingCount = items.filter((i) => i.type === "coding").length;
  const flaggedCount = items.filter((i) => flagged[i.id]).length;

  const setResponse = (r: Response) => {
    const was = isAnswered(responses[current.id]);
    const now = isAnswered(r);
    setResponses((prev) => ({ ...prev, [current.id]: r }));
    if (!was && now) {
      // A newly answered question: its answer-sheet cell pops; halfway and the last one get a word.
      setPopped((p) => ({ id: current.id, n: p.n + 1 }));
      const count = answeredCount + 1;
      const half = Math.ceil(items.length / 2);
      if (exam.paused) setCheer(null); // Under maintenance there is nothing to hand in yet.
      else if (count === items.length) setCheer({ text: "全部作答完成，检查一下就能交卷啦", n: Date.now() });
      else if (count === half && items.length >= 4) setCheer({ text: "已经过半，保持这个节奏", n: Date.now() });
    }
    const typing = r.kind === "text" || r.kind === "code" || r.kind === "blank";
    schedule(current.id, { response: r }, typing ? 800 : 150);
  };
  const toggleFlag = () => {
    const next = !flagged[current.id];
    setFlagged((f) => ({ ...f, [current.id]: next }));
    schedule(current.id, { flagged: next }, 150);
  };
  const go = (i: number) => {
    setIndex(Math.max(0, Math.min(items.length - 1, i)));
    setSheetOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Keyboard: ←/→ between questions, letters pick options (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, [contenteditable=true], [role=dialog]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else if (current.options && /^[a-j]$/i.test(e.key)) {
        const o = current.options[e.key.toLowerCase().charCodeAt(0) - 97];
        if (!o) return;
        const r = responses[current.id];
        if (current.type === "single") setResponse({ kind: "single", choice: o.id });
        else if (current.type === "multiple") {
          const chosen = r?.kind === "multiple" ? r.choices : [];
          setResponse({ kind: "multiple", choices: chosen.includes(o.id) ? chosen.filter((c) => c !== o.id) : [...chosen, o.id] });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });


  // Warn before leaving with unsaved answers.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (queued.current.size || inflight.current.size) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  const shape: AnswerQuestion = { type: current.type, options: current.options, blankCount: current.blankCount, coding: current.coding, questionId: current.questionId, judge, snippet: current.snippet as AnswerQuestion["snippet"] };

  const sheet = (
    <div>
      <div className="mb-3 flex items-center justify-between text-sm">
        <span className="font-medium">答题卡</span>
        <span className="tabular text-ink-3">
          {answeredCount}/{items.length}
        </span>
      </div>
      <ol className="grid grid-cols-6 gap-1.5 sm:grid-cols-5">
        {items.map((it, i) => {
          const done = isAnswered(responses[it.id]);
          return (
            <li key={it.id}>
              <button
                key={popped.id === it.id ? popped.n : 0}
                type="button"
                onClick={() => go(i)}
                aria-current={i === index ? "step" : undefined}
                aria-label={`第 ${i + 1} 题，${TYPE_LABEL[it.type]}，${done ? "已作答" : "未作答"}${flagged[it.id] ? "，已标记" : ""}`}
                className={clsx(
                  "tabular relative flex h-10 w-full items-center justify-center rounded-lg text-sm font-medium transition-colors",
                  popped.id === it.id && popped.n > 0 && done && "zl-cell-pop",
                  done ? "bg-pine text-on-pine" : "border border-line-strong bg-surface text-ink-2 hover:border-pine/40",
                  i === index && "ring-2 ring-pine ring-offset-2 ring-offset-surface",
                )}
              >
                {i + 1}
                {flagged[it.id] && <span className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-surface bg-hard" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-2xs text-ink-3">
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded bg-pine" aria-hidden="true" />
          已答
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded border border-line-strong" aria-hidden="true" />
          未答
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded-full bg-hard" aria-hidden="true" />
          标记
        </span>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/90 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Link href="/exams" className="-ml-2 inline-flex h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm text-ink-2 hover:bg-wash-2 hover:text-ink" aria-label={exam.paused ? "暂时离开（计时已暂停）" : "暂时离开（答案已保存，计时继续）"}>
            <X className="size-5" aria-hidden="true" />
            <span className="hidden sm:inline">离开</span>
          </Link>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-ink-2">{exam.title}</div>
            <div className="text-2xs text-ink-3" aria-live="polite">
              {exam.paused ? (
                <span className="inline-flex items-center gap-1 text-hard">
                  <CirclePause className="size-3 shrink-0" aria-hidden="true" /> 计时已暂停，答案先存在本机
                </span>
              ) : saveState === "saving" ? (
                <span className="inline-flex items-center gap-1">
                  <Spinner className="size-3" /> 保存中
                </span>
              ) : saveState === "error" ? (
                <span className="inline-flex items-center gap-1 text-again">
                  <CloudOff className="size-3" aria-hidden="true" /> 未能保存，已暂存在本机，联网后自动重试
                </span>
              ) : saveState === "saved" ? (
                <span className="inline-flex items-center gap-1">
                  <Check className="size-3" aria-hidden="true" /> 答案已保存
                </span>
              ) : (
                "作答过程中不显示对错"
              )}
            </div>
          </div>
          {remaining !== null ? <CountdownDisplay ms={remaining} /> : <ElapsedBadge startedAt={exam.startedAt} now={exam.now} paused={exam.paused} />}
          {/* One primary 交卷 per screen: below lg the bottom bar has it, so this one is hidden there. */}
          <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(true)} disabled={submitting || timeUp} className="hidden lg:inline-flex">
            <Send className="size-4" aria-hidden="true" />
            交卷
          </Button>
        </div>
        <div className="h-0.5 bg-line/60" aria-hidden="true">
          <div className="relative h-full bg-gradient-to-r from-pine/70 to-pine transition-[width] duration-700 ease-out" style={{ width: `${(answeredCount / items.length) * 100}%` }}>
            {answeredCount > 0 && answeredCount < items.length && <span className="zl-progress-head absolute -top-[3px] -right-1 size-2 rounded-full bg-pine shadow-[0_0_10px_var(--pine)]" />}
          </div>
        </div>
      </header>

      {cheer && (
        <div key={cheer.n} role="status" className="pointer-events-none fixed top-20 left-1/2 z-40 -translate-x-1/2 animate-pop">
          <span className="inline-flex items-center gap-2 rounded-full border border-pine/20 bg-surface/95 px-4 py-2 text-sm font-medium text-pine shadow-float backdrop-blur-md">
            <Sparkles className="size-4" aria-hidden="true" />
            {cheer.text}
          </span>
        </div>
      )}
      {toast && (
        <div role="alert" className="fixed top-20 left-1/2 z-40 -translate-x-1/2 animate-pop rounded-2xl bg-again px-5 py-3 text-sm font-medium text-white shadow-float">
          <span className="inline-flex items-center gap-2">
            <AlarmClock className="size-4 animate-countdown" aria-hidden="true" />
            还剩 1 分钟，到时将自动交卷
          </span>
        </div>
      )}

      <div className="mx-auto grid max-w-5xl gap-8 px-4 pt-6 pb-36 sm:px-6 lg:grid-cols-[minmax(0,1fr)_260px] lg:pb-16">
        <main key={current.id} className={clsx("min-w-0", stepDir && "zl-swap")} style={{ ["--dir" as string]: stepDir } as React.CSSProperties}>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="tabular font-semibold text-pine">
              第 {index + 1} / {items.length} 题
            </span>
            {isAnswered(responses[current.id]) && (
              <span key={`done-${popped.id === current.id ? popped.n : 0}`} className="inline-flex shrink-0 animate-pop items-center gap-1 whitespace-nowrap rounded-full bg-good-soft px-2 py-0.5 text-xs font-medium text-good">
                <Check className="size-3" aria-hidden="true" />
                已作答
              </span>
            )}
            <Badge tone="outline">{TYPE_LABEL[current.type]}</Badge>
            {current.topicName && <Badge tone="pine">{current.topicName}</Badge>}
            <span className="text-xs text-ink-3">{DIFFICULTY_LABEL[current.difficulty]}</span>
            <ToggleChip className="ml-auto" tone="hard" pressed={!!flagged[current.id]} onChange={toggleFlag} icon={<Flag className={clsx(flagged[current.id] && "fill-current")} aria-hidden="true" />}>
              {flagged[current.id] ? "已标记" : "标记"}
            </ToggleChip>
          </div>
          <div className="text-xl font-semibold leading-relaxed tracking-tight sm:text-heading">
            {current.title && <h2 className="mb-4 text-2xl font-semibold">{current.title}</h2>}
            <Markdown className="prose-question">{current.prompt}</Markdown>
            {current.type === "coding" && <CodingStatement coding={current.coding} />}
          </div>
          <div className="mt-6">
            <AnswerInput question={shape} value={responses[current.id] ?? null} onChange={setResponse} disabled={timeUp || submitting} idPrefix={`exam-${current.id}`} />
            {current.options && (
              <p className="mt-3 hidden text-xs text-ink-3 sm:block">
                键盘：{optionLetter(0)}–{optionLetter(current.options.length - 1)} 选择 · ←/→ 切换题目
              </p>
            )}
          </div>
          <div className="mt-8 flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={() => go(index - 1)} disabled={index === 0}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              上一题
            </Button>
            {index < items.length - 1 ? (
              <Button variant="secondary" onClick={() => go(index + 1)} className={clsx(isAnswered(responses[current.id]) && "zl-sheen-once")} key={`next-${current.id}-${isAnswered(responses[current.id])}`}>
                下一题
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={() => setConfirmOpen(true)} disabled={submitting || timeUp} className="lg:hidden">
                  <Send className="size-4" aria-hidden="true" />
                  检查并交卷
                </Button>
                <Button variant="primary" onClick={() => setConfirmOpen(true)} disabled={submitting || timeUp} className="hidden lg:inline-flex">
                  <Send className="size-4" aria-hidden="true" />
                  检查并交卷
                </Button>
              </>
            )}
          </div>
        </main>
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-2xl border border-line bg-surface p-4 shadow-soft">{sheet}</div>
        </aside>
      </div>

      {/* Mobile: answer sheet and submit */}
      <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-30 border-t border-line bg-surface/95 backdrop-blur-md lg:hidden">
        {sheetOpen && <div className={clsx("max-h-[50dvh] border-b border-line px-4 py-4 animate-reveal", scrollArea("y", { fade: false }))}>{sheet}</div>}
        <div className="flex items-center gap-2 px-4 py-3">
          <Button variant="secondary" onClick={() => setSheetOpen((o) => !o)} aria-expanded={sheetOpen} className="flex-1">
            <LayoutGrid className="size-4" aria-hidden="true" />
            答题卡 {answeredCount}/{items.length}
          </Button>
          <Button variant="primary" onClick={() => setConfirmOpen(true)} disabled={submitting || timeUp} className="flex-1">
            <Send className="size-4" aria-hidden="true" />
            交卷
          </Button>
        </div>
      </div>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        dismissible={!submitting}
        size="sm"
        title="确认交卷？"
        description={
          <>
            {unanswered > 0 ? `还有 ${unanswered} 道未作答，未作答按错误计分（不会进入错题本）` : "全部作答完成，辛苦了"}
            {flaggedCount > 0 && `，有 ${flaggedCount} 道标记了待检查`}
            ，交卷后立即判分并显示解析
            {essayCount > 0 && `；其中 ${essayCount} 道问答题要你对照参考答案自评，自评后才计入得分`}
            {codingCount > 0 && `；编程题按测试用例评测，没有测试用例的同样需要自评`}
          </>
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={submitting}>
              继续作答
            </Button>
            <Button variant="primary" loading={submitting} onClick={() => submit(false)} data-autofocus>
              交卷
            </Button>
          </>
        }
      >
        {unanswered > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-ink-3">未作答：</span>
            {items.map((it, i) =>
              isAnswered(responses[it.id]) ? null : (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => {
                    setConfirmOpen(false);
                    go(i);
                  }}
                  className="zl-press tabular h-8 min-w-8 rounded-lg border border-line-strong px-2 text-sm hover:border-pine/40"
                >
                  {i + 1}
                </button>
              ),
            )}
          </div>
        )}
        {judging && (
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-3" role="status">
            <Spinner className="size-4" />
            {judging}
          </p>
        )}
        {submitError && <p className="mt-3 text-sm text-again">{submitError}</p>}
      </Dialog>

      {(timeUp || (submitting && !confirmOpen)) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-paper/80 backdrop-blur-sm" role="alertdialog" aria-live="assertive" aria-label="正在交卷">
          <div className="flex animate-pop flex-col items-center gap-3 rounded-card border border-line bg-surface px-8 py-7 shadow-float">
            <AlarmClock className={clsx("size-8", timeUp ? "text-again" : "text-pine")} aria-hidden="true" />
            <p className="font-semibold">{timeUp ? "时间到，正在自动交卷…" : "正在交卷…"}</p>
            {judging && (
              <p className="text-sm text-ink-3" role="status">
                {judging}
              </p>
            )}
            {submitError ? (
              <Button variant="primary" onClick={() => submit(timeUp)}>
                重试交卷
              </Button>
            ) : (
              <Spinner className="size-5 text-ink-3" />
            )}
            {submitError && <p className="max-w-xs text-center text-sm text-again">{submitError}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
