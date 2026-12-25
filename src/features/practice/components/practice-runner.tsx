"use client";

import { SIMILAR_TYPES } from "@/features/ai/schemas";
import { CodingStatement } from "@/components/content/coding-statement";
import { useStepDirection } from "@/components/ui/swap";
import { Disclosure } from "@/components/ui/disclosure";
import { CODING_LANGUAGES, type CodingKey, type CodingLanguage, repeatsBoard } from "@/lib/question-types";
import { codeDraftKey, type CodeValue, type JudgeSetup } from "@/components/code/coding-workbench";
import { starterFor } from "@/lib/coding-languages";
import { clsx } from "clsx";
import { ArrowRight, CheckCircle2, BookOpen, ChevronDown, ChevronLeft, Code2, Eye, Flag, Keyboard, Pause, PenLine, Send, SkipForward, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { SpeakButton } from "@/components/speech/speak-button";
import { answerSpeech, questionSpeech } from "@/lib/speech";
import { Markdown } from "@/components/markdown";
import { mdToPlain } from "@/lib/plain-text";
import { PickText } from "@/features/questions/components/pick-text";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { useUser } from "@/components/shell/user-context";
import { Menu } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { clearDraft, draftKey, readDraft, useStoredDraft, writeDraft } from "@/lib/drafts";
import { checkRecall, keyPoints, ratingFor, type RecallCheck } from "@/lib/recall";
import { Checkbox } from "@/components/ui/choice";
import { DesignAnswer } from "@/components/content/design-answer";
import { PointMark } from "@/components/content/point-mark";
import { FocusControls } from "./focus-controls";
import { AnswerInput, answerShape, emptyResponse } from "@/components/content/answer-input";
import { AnswerKeyView } from "@/components/content/answer-key-view";
import { StopwatchDisplay, useStopwatch } from "@/components/content/timer";
import { isAnswered, isObjective, isWritten, openAnswerText, responseSchema, TYPE_LABEL, type DesignResponse, type Response } from "@/lib/question-types";
import type { AiFeedback } from "@/features/ai/schemas";
import { callAction, type ActionResult } from "@/lib/result";
import { describeInterval, RATING_LABEL, type Rating } from "@/lib/review/scheduler";
import { RatingButtons } from "@/components/content/rating-buttons";
import { DIFFICULTY_LABEL } from "@/lib/validation/schemas";
import { savePersonalAnswerAction } from "@/features/questions/actions";
import { aiGradeItemAction, answerItemAction, undoRatingAction, finishSessionAction, pauseSessionAction, rateItemAction, skipItemAction } from "../actions";
import type { AnswerResult, RateResult } from "../service";
import { CodingPractice } from "./coding-practice";
import type { SessionItemView, SessionView } from "../service";
import { KnowledgeDrawer } from "./knowledge-drawer";
import { isWrongItem, SessionSummary } from "./session-summary";
import { QuestionNote } from "@/components/content/question-note";
import { AnswerFeedback } from "@/components/content/answer-feedback";
import { StreakFlame } from "@/components/content/streak-flame";
import { useSwipeNav } from "@/lib/motion/swipe";
import { AiPanel } from "@/features/ai/components/ai-grade-panel";
import { AiReviewPanel } from "@/features/ai/components/ai-review-panel";
import { LIMITS } from "@/lib/validation/limits";
import { noteStudy } from "@/features/rewards/signal";
import { TourTrigger } from "@/features/onboarding/components/tour";
import { PRACTICE_TOUR, RATE_TOUR } from "@/features/onboarding/tours";

type SaveError = { message: string; reason?: string; retryable: boolean; auth?: boolean };

function newRequestId() {
  return crypto.randomUUID();
}

export function PracticeRunner({
  session,
  timezone,
  aiEnabled = false,
  judge = { mode: "browser" },
}: {
  session: SessionView;
  timezone: string;
  aiEnabled?: boolean;
  /** How coding answers are judged. */
  judge?: JudgeSetup;
}) {
  const router = useRouter();
  const user = useUser();
  const [items, setItems] = useState(session.items);
  const toast = useToast();
  const [closed, setClosed] = useState(session.status === "completed" || session.status === "abandoned");
  // A coding question that was just accepted stays on screen until the learner moves on.
  const [holdId, setHoldId] = useState<string | null>(null);
  const [closeAfterHold, setCloseAfterHold] = useState(false);
  const current = useMemo(() => (holdId ? items.find((i) => i.id === holdId) : null) ?? items.find((i) => i.status === "pending") ?? null, [items, holdId]);
  // Per-question view state is keyed by item id, so moving to the next question resets it.
  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  const [fullFor, setFullFor] = useState<string | null>(null);
  const [saving, setSaving] = useState<Rating | "skip" | null>(null);
  const [error, setError] = useState<SaveError | null>(null);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [leaving, startLeaving] = useTransition();
  const requestIds = useRef(new Map<string, string>());
  const topRef = useRef<HTMLDivElement>(null);
  const watch = useStopwatch(session.elapsedMs, !closed);
  // Answers typed for objective / coding questions, and the server's grades (restored on resume).
  const [responses, setResponses] = useState<Record<string, Response>>({});
  const [checks, setChecks] = useState<Record<string, AnswerResult>>(() =>
    Object.fromEntries(
      session.items
        .filter((i) => i.response && isObjective(i.type))
        .map((i) => [i.id, { correct: i.isCorrect, score: i.score, suggested: null, replayed: true }]),
    ),
  );
  const [met, setMet] = useState<Record<string, boolean[]>>({});
  const [ai, setAi] = useState<Record<string, AiFeedback>>(() =>
    Object.fromEntries(session.items.filter((i) => i.aiFeedback).map((i) => [i.id, i.aiFeedback!])),
  );
  const [aiBusy, setAiBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  // Coding: reference answer opened before passing; accepted submissions; self-assessed fallback.
  const [viewedAnswer, setViewedAnswer] = useState<Record<string, boolean>>({});
  // Finished coding items: the rating and the submission that passed (0: given up).
  const [accepted, setAccepted] = useState<Record<string, { rating: Rating; attempts: number }>>({});
  const [selfAssessFor, setSelfAssessFor] = useState<string | null>(null);
  const storedCode = useStoredDraft(
    current?.type === "coding" ? codeDraftKey(user.id, current.questionId, (current.answerKey as CodingKey | null)?.language ?? "javascript") : draftKey(user.id, "code:none"),
  );

  // Looking back at a finished question of this session (read-only), or null for the current one.
  const [viewId, setViewId] = useState<string | null>(null);
  const viewed = viewId ? (items.find((i) => i.id === viewId && i.status !== "pending") ?? null) : null;
  // Questions slide in from the side they come from (forward from the right, back from the left).
  const stepDir = useStepDirection(items.findIndex((i) => i.id === (viewed ?? current)?.id));
  // Finished questions and the current one, in session order: what 上一题 / 下一题 step through.
  const trail = items.filter((i) => i.status !== "pending" || i.id === current?.id);
  const shownIndex = trail.findIndex((i) => i.id === (viewed ?? current)?.id);
  const prevItem = shownIndex > 0 ? trail[shownIndex - 1] : null;
  const goPrev = () => prevItem && setViewId(prevItem.id);
  const goNext = () => {
    const next = trail[shownIndex + 1];
    setViewId(next && next.id !== current?.id ? next.id : null);
  };

  // Right answers in a row so far (graded right, or self-rated 熟悉), and the streak the current
  // answer broke: the flame in the header and the feedback follow them.
  const streakOf = (list: SessionItemView[]) => {
    let n = 0;
    for (const i of list) {
      if (i.isCorrect === true || (i.isCorrect === null && i.status === "rated" && i.rating === "good")) n++;
      else if (i.isCorrect === false || (i.status === "rated" && i.rating !== "good")) n = 0;
    }
    return n;
  };
  const done = items.filter((i) => i.status !== "pending" || i.isCorrect !== null);
  const streak = streakOf(done);
  const streakBefore = streakOf(done.filter((i) => i.id !== current?.id));
  const broke = current && (current.isCorrect === false || (current.status === "rated" && current.isCorrect === null && current.rating !== "good")) ? streakBefore : 0;
  const total = items.length;
  const doneCount = items.filter((i) => i.status !== "pending").length;
  const position = current ? items.indexOf(current) + 1 : total;

  // 背题模式: every answer is on screen at once, and every question is self-rated.
  const recite = session.recite;
  const objective = !recite && !!current && isObjective(current.type);
  const instant = !recite && !!current && (current.type === "single" || current.type === "judge");
  const codingJudged = !recite && !!current && current.type === "coding" && selfAssessFor !== current.id;
  const revealed = !!current && (recite || revealedFor === current.id || (objective && !!checks[current.id]));
  const showFull = !!current && fullFor === current.id;
  const setRevealed = () => current && setRevealedFor(current.id);
  const setShowFull = () => current && setFullFor(current.id);

  useEffect(() => {
    topRef.current?.scrollIntoView({ block: "start" });
  }, [current?.id, viewId]);

  const requestIdFor = useCallback(
    (itemId: string) => {
      const storeKey = `zl:${user.id}:req:${itemId}`;
      let rid = requestIds.current.get(itemId);
      if (!rid) {
        try {
          rid = window.sessionStorage.getItem(storeKey) ?? undefined;
        } catch {
          /* ignore */
        }
      }
      if (!rid) rid = newRequestId();
      requestIds.current.set(itemId, rid);
      try {
        window.sessionStorage.setItem(storeKey, rid);
      } catch {
        /* ignore */
      }
      return rid;
    },
    [user.id],
  );

  function handleFailure(res: Extract<ActionResult<unknown>, { ok: false }>, item: SessionItemView) {
    const reason = typeof res.reason === "string" ? res.reason : undefined;
    if (res.code === "UNAUTHENTICATED") {
      setError({ message: res.message, retryable: false, auth: true });
    } else if (reason === "UNAVAILABLE") {
      setError(null);
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: "unavailable" } : i)));
    } else if (reason === "SESSION_CLOSED") {
      setError({ message: res.message, reason, retryable: false });
    } else if (res.code === "CONFLICT" || res.code === "NOT_FOUND") {
      setError({ message: res.message, reason, retryable: false });
    } else {
      setError({ message: res.message || "保存失败", retryable: true });
    }
  }

  function forgetRequest(itemId: string) {
    requestIds.current.delete(itemId);
    try {
      window.sessionStorage.removeItem(`zl:${user.id}:req:${itemId}`);
    } catch {
      /* ignore */
    }
  }

  /** `hold`: keep the question on screen afterwards (giving up on a coding question). */
  async function rate(rating: Rating, { force = false, hold = false } = {}) {
    if (!current || (!revealed && !force) || saving) return;
    const item = current;
    setSaving(rating);
    setError(null);
    const res = await callAction(() =>
      rateItemAction({
        sessionId: session.id,
        itemId: item.id,
        rating,
        requestId: requestIdFor(item.id),
        expectedStateVersion: item.stateVersion,
        elapsedMs: watch.read(),
      }),
    );
    setSaving(null);
    if (res.ok) {
      forgetRequest(item.id);
      setError(null);
      noteStudy();
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status: "rated", rating: res.data.rating, stateVersion: res.data.stateVersion, nextDueAt: res.data.nextDueAt } : i)),
      );
      if (hold) {
        setHoldId(item.id);
        setAccepted((a) => ({ ...a, [item.id]: { rating: res.data.rating, attempts: 0 } }));
        if (res.data.sessionCompleted) setCloseAfterHold(true);
        return;
      }
      if (res.data.sessionCompleted) setClosed(true);
      if (!res.data.replayed) {
        toast({
          key: "rating",
          tone: "success",
          title: `已记为「${RATING_LABEL[rating]}」`,
          description: `下次复习：${describeInterval(item.previews[rating])}后`,
          action: { label: "撤销", onClick: () => void undo(item) },
          duration: 5000,
        });
      }
    } else {
      handleFailure(res, item);
    }
  }

  async function undo(item: SessionItemView) {
    const res = await callAction(() => undoRatingAction(session.id, item.id));
    if (!res.ok) return void toast({ tone: "error", title: res.message });
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: "pending", rating: null, stateVersion: res.data.stateVersion } : i)));
    setRevealedFor(item.id);
    setClosed(false);
    toast({ key: "rating", tone: "info", title: "已撤销，重新选择掌握程度" });
  }

  async function skip() {
    if (!current || saving || current.status !== "pending") return;
    const item = current;
    setSaving("skip");
    setError(null);
    const res = await callAction(() => skipItemAction(session.id, item.id, watch.read()));
    setSaving(null);
    if (res.ok) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: "skipped" } : i)));
      if (res.data.sessionCompleted) setClosed(true);
    } else {
      handleFailure(res, item);
    }
  }

  // A saved note shows on every item of the same question (looking back included).
  const saveNoteLocally = (questionId: string, note: string) => setItems((prev) => prev.map((i) => (i.questionId === questionId ? { ...i, note } : i)));

  // 排序题: the shuffled order on screen is already an answer.
  const responseFor = (item: SessionItemView): Response | null =>
    responses[item.id] ?? item.response ?? (item.type === "ordering" ? emptyResponse(answerShape(item.type, item.options, item.answerKey)) : null);

  /** The code being written for a coding item: this session's answer, the device draft, or the starter. */
  function codeFor(item: SessionItemView): CodeValue {
    const r = responseFor(item);
    const key = item.answerKey as CodingKey;
    if (r?.kind === "code" && (CODING_LANGUAGES as readonly string[]).includes(r.language ?? "")) return { language: r.language as CodingLanguage, code: r.code };
    return { language: key.language, code: storedCode ?? starterFor(key.language, key) };
  }

  function codingAccepted(item: SessionItemView, rated: RateResult, attempts: number) {
    forgetRequest(item.id);
    setError(null);
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: "rated", rating: rated.rating, stateVersion: rated.stateVersion, isCorrect: true, score: 1 } : i)));
    setAccepted((a) => ({ ...a, [item.id]: { rating: rated.rating, attempts } }));
    setHoldId(item.id);
    if (rated.sessionCompleted) setCloseAfterHold(true);
  }

  function nextQuestion() {
    setHoldId(null);
    setViewId(null);
    if (closeAfterHold) setClosed(true);
  }

  /** Coding: stop here; recorded as 不会 (again). */
  function giveUp() {
    if (!current) return;
    setRevealedFor(current.id);
    setViewedAnswer((v) => ({ ...v, [current.id]: true }));
    void rate("again", { force: true, hold: true });
  }

  /** Objective / coding: send the answer; the server grades it and the result is revealed. */
  async function submitAnswer(override?: Response) {
    if (!current || checking) return;
    const item = current;
    const response = override ?? responseFor(item) ?? (item.type === "coding" ? { kind: "code" as const, code: "" } : null);
    if (!response || (objective && !isAnswered(response))) return;
    setChecking(true);
    setError(null);
    // Objective answers are rated by their grade when they are submitted (no self-rating).
    const rateWith = isObjective(item.type) ? { requestId: requestIdFor(item.id), expectedStateVersion: item.stateVersion } : undefined;
    const res = await callAction(() => answerItemAction({ sessionId: session.id, itemId: item.id, response, elapsedMs: watch.read(), rate: rateWith }));
    setChecking(false);
    if (!res.ok) return handleFailure(res, item);
    const rated = res.data.rated;
    setChecks((c) => ({ ...c, [item.id]: res.data }));
    setItems((prev) =>
      prev.map((i) =>
        i.id === item.id
          ? { ...i, response, isCorrect: res.data.correct, score: res.data.score, ...(rated ? { status: "rated" as const, rating: rated.rating, stateVersion: rated.stateVersion } : {}) }
          : i,
      ),
    );
    setRevealedFor(item.id);
    if (rated) noteStudy();
    if (rated) {
      forgetRequest(item.id);
      // The graded question stays on screen until the learner moves on.
      setHoldId(item.id);
      if (rated.sessionCompleted) setCloseAfterHold(true);
    }
  }

  /** 系统设计题: the design being drawn: of this session, or the draft on this device. */
  const designDraftKey = (item: SessionItemView) => draftKey(user.id, `practice-design:${item.questionId}`);
  function designFor(item: SessionItemView): DesignResponse | null {
    const r = responses[item.id] ?? item.response;
    return r?.kind === "design" ? r : designDraft(readDraft<string>(designDraftKey(item))?.value);
  }

  /** Essay and design: reveal immediately; the answer (if any) is stored for review in the background. */
  function revealWritten() {
    if (!current) return;
    const item = current;
    setRevealed();
    const text = readDraft<string>(draftKey(user.id, `practice-answer:${item.questionId}`))?.value ?? "";
    const response: Response | null = item.type === "design" ? designFor(item) : { kind: "text", text };
    if (response && isAnswered(response)) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, response } : i)));
      void callAction(() => answerItemAction({ sessionId: session.id, itemId: item.id, response, elapsedMs: watch.read() })).then((res) => {
        // A design is kept with the practice; the next time starts with an empty board.
        if (res.ok && item.type === "design") clearDraft(designDraftKey(item));
      });
    }
  }

  /** 默写对照 of an essay answered in writing before revealing it. */
  function recallFor(item: SessionItemView) {
    return item.type === "essay" && item.response?.kind === "text" ? checkRecall(item.response.text, item.keyPointsMd) : null;
  }

  /** 系统设计题: which key points the design meets, as ticked by the learner (at first: those the AI found covered, or its words mention). */
  function metPoints(item: SessionItemView): boolean[] {
    const judged = ai[item.id]?.points;
    if (judged && !met[item.id]) return keyPoints(item.keyPointsMd).map((_, i) => judged[i]?.status === "covered");
    const said = item.response?.kind === "design" ? checkRecall(openAnswerText(item.response), item.keyPointsMd) : null;
    return met[item.id] ?? keyPoints(item.keyPointsMd).map((_, i) => said?.points[i]?.status === "covered");
  }
  const metSuggestion = (item: SessionItemView) => {
    if (item.type !== "design" || !(met[item.id] || item.response)) return null;
    const points = metPoints(item);
    return points.length ? ratingFor(points.filter(Boolean).length / points.length) : null;
  };

  async function requestAiGrade() {
    if (!current) return;
    const item = current;
    const r = responseFor(item);
    const answer = r ? openAnswerText(r) : readDraft<string>(draftKey(user.id, `practice-answer:${item.questionId}`))?.value ?? "";
    if (!answer.trim()) return setError({ message: "先写下你的回答，AI 才能评分", retryable: false });
    setAiBusy(true);
    setError(null);
    const res = await callAction(() => aiGradeItemAction({ sessionId: session.id, itemId: item.id, answer }));
    setAiBusy(false);
    if (res.ok) setAi((a) => ({ ...a, [item.id]: res.data }));
    else setError({ message: res.message, retryable: true });
  }

  function pauseAndLeave() {
    startLeaving(async () => {
      await callAction(() => pauseSessionAction(session.id, watch.read()));
      router.push("/today");
    });
  }

  function finishEarly() {
    startLeaving(async () => {
      const res = await callAction(() => finishSessionAction(session.id, watch.read()));
      if (res.ok) setClosed(true);
      else setError({ message: res.message, retryable: false });
    });
  }

  // Keyboard: Space/Enter reveal or submit · 1/2/3 rate · ←/→ previous / next · S skip. Ignored while typing.
  const held = !!current && current.status === "rated" && holdId === current.id;
  // Phones: swipe right for the previous question, left for the next once this one is done.
  const canAdvance = !!viewed || (held && (objective || (current?.type === "coding" && !!accepted[current.id])));
  const mainRef = useSwipeNav({ onPrev: prevItem ? goPrev : null, onNext: canAdvance ? (viewed ? goNext : nextQuestion) : null, enabled: !drawerId });

  // After the session: looking back at its wrong answers only (from the result page).
  const [wrongView, setWrongView] = useState<string | null>(null);
  const wrongItems = items.filter(isWrongItem);
  const wrongIndex = wrongItems.findIndex((i) => i.questionId === wrongView);
  const wrongDir = useStepDirection(wrongIndex);
  const stepWrong = (d: number) => {
    const next = wrongItems[wrongIndex + d];
    if (next) setWrongView(next.questionId);
  };
  const reviewRef = useSwipeNav({ onPrev: wrongIndex > 0 ? () => stepWrong(-1) : null, onNext: wrongIndex < wrongItems.length - 1 ? () => stepWrong(1) : null, enabled: !!wrongView && !drawerId });
  useEffect(() => {
    if (!wrongView) return;
    window.scrollTo({ top: 0 });
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable=true]")) return;
      if (e.key === "ArrowLeft") stepWrong(-1);
      else if (e.key === "ArrowRight") stepWrong(1);
      else if (e.key === "Escape" && !drawerId) setWrongView(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      if (drawerId || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowLeft") {
        if (prevItem) {
          e.preventDefault();
          goPrev();
        }
        return;
      }
      if (viewed) {
        if (e.key === "ArrowRight" || (e.key === "Enter" && t?.tagName !== "BUTTON" && t?.tagName !== "A")) {
          e.preventDefault();
          goNext();
        }
        return;
      }
      if (held && objective) {
        if (e.key === "ArrowRight" || (e.key === "Enter" && t?.tagName !== "BUTTON" && t?.tagName !== "A")) {
          e.preventDefault();
          nextQuestion();
        }
        return;
      }
      if (!revealed && current && (current.type === "single" || current.type === "multiple") && /^[a-j]$/i.test(e.key)) {
        const opt = current.options?.[e.key.toLowerCase().charCodeAt(0) - 97];
        if (!opt) return;
        const prev = responseFor(current);
        const chosen = prev?.kind === "multiple" ? prev.choices : [];
        const next: Response =
          current.type === "single"
            ? { kind: "single", choice: opt.id }
            : { kind: "multiple", choices: chosen.includes(opt.id) ? chosen.filter((c) => c !== opt.id) : [...chosen, opt.id] };
        setResponses((r) => ({ ...r, [current.id]: next }));
        if (current.type === "single") void submitAnswer(next);
      } else if (codingJudged) {
        return;
      } else if (!revealed && (e.key === " " || e.key === "Enter") && t?.tagName !== "BUTTON" && t?.tagName !== "A") {
        e.preventDefault();
        if (current && isWritten(current.type)) revealWritten();
        else void submitAnswer();
      } else if (revealed && !objective && ["1", "2", "3"].includes(e.key)) {
        void rate((["again", "hard", "good"] as const)[Number(e.key) - 1]);
      } else if (e.key === "s" || e.key === "S") {
        void skip();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if ((closed || !current) && wrongView && wrongIndex >= 0) {
    const item = wrongItems[wrongIndex];
    return (
      <div className="min-h-dvh bg-paper">
        <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/90 backdrop-blur-md print:hidden">
          <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
            <Button variant="ghost" size="sm" onClick={() => setWrongView(null)} className="-ml-2 h-11 px-2.5">
              <ChevronLeft className="size-[18px]" aria-hidden="true" />
              返回结果
            </Button>
            <div className="flex flex-1 items-center gap-3">
              <span className="text-sm font-semibold text-again">错题回顾</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
                <div className="h-full rounded-full bg-again/70 transition-[width] duration-300" style={{ width: `${((wrongIndex + 1) / wrongItems.length) * 100}%` }} />
              </div>
              <span className="tabular shrink-0 text-sm font-medium text-ink-2">
                {wrongIndex + 1} / {wrongItems.length}
              </span>
            </div>
          </div>
        </header>
        <main ref={reviewRef} className="mx-auto max-w-3xl px-4 pt-6 pb-40 sm:px-6 sm:pt-10">
          <ReviewedArticle key={`wrong-${item.id}`} dir={wrongDir} item={item} position={items.indexOf(item) + 1} onKnowledge={setDrawerId} onNote={saveNoteLocally} aiReview={<AiReviewPanel enabled={aiEnabled} sessionId={session.id} itemId={item.id} questionId={item.questionId} review={item.aiReview} similar={SIMILAR_TYPES.includes(item.type)} onReview={(r) => setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, aiReview: r } : i)))} />} />
        </main>
        <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-20 border-t border-line bg-surface/95 backdrop-blur-md">
          <div className="mx-auto grid max-w-3xl grid-cols-2 gap-2 px-4 py-3 sm:px-6 sm:py-4">
            <Button variant="secondary" size="lg" disabled={wrongIndex === 0} onClick={() => stepWrong(-1)}>
              <ChevronLeft className="size-[18px]" aria-hidden="true" />
              上一道错题
            </Button>
            {wrongIndex < wrongItems.length - 1 ? (
              <Button variant="primary" size="lg" onClick={() => stepWrong(1)}>
                下一道错题
                <ArrowRight className="size-[18px]" aria-hidden="true" />
              </Button>
            ) : (
              <Button variant="primary" size="lg" onClick={() => setWrongView(null)}>
                看完了，返回结果
              </Button>
            )}
          </div>
        </div>
        {drawerId && <KnowledgeDrawer id={drawerId} onClose={() => setDrawerId(null)} />}
      </div>
    );
  }
  if (closed || !current) {
    return <SessionSummary sessionId={session.id} items={items} kind={session.kind} timezone={timezone} elapsedMs={watch.read()} onReviewWrong={setWrongView} />;
  }

  return (
    <div className="min-h-dvh bg-paper" ref={topRef}>
      {/* How to answer, only until the answer shows (then it has been done). */}
      <TourTrigger tour={PRACTICE_TOUR} when={!revealed} />
      {/* Focus mode header: no main navigation, only exit and progress. */}
      <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/90 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <Button variant="ghost" size="sm" onClick={pauseAndLeave} loading={leaving} aria-label="暂停并退出" className="-ml-2 h-11 px-2.5">
            {!leaving && <X className="size-5" aria-hidden="true" />}
            <span className="hidden sm:inline">暂停退出</span>
          </Button>
          <div className="flex flex-1 items-center gap-3" data-tour="practice-progress">
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-wash-3"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={doneCount}
              aria-label="练习进度"
            >
              <div className="h-full rounded-full bg-pine transition-[width] duration-300" style={{ width: `${(doneCount / total) * 100}%` }} />
            </div>
            <span className="tabular shrink-0 text-sm font-medium text-ink-2">
              {position} / {total}
            </span>
          </div>
          <StreakFlame streak={streak} className="-my-2 shrink-0" />
          <StopwatchDisplay ms={watch.read()} className="shrink-0" />
          <FocusControls />
          {/* Phones go back with a swipe (and the header has no room); wider screens have the button. */}
          <Button variant="ghost" size="sm" onClick={goPrev} disabled={!prevItem} className="hidden h-11 px-2.5 sm:inline-flex" aria-label="上一题" title="查看上一题（←）">
            <ChevronLeft className="size-[18px]" aria-hidden="true" />
            <span className="hidden sm:inline">上一题</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={skip} disabled={!!saving || !!viewed || held} className="-mr-2 h-11 px-2.5" aria-label="跳过本题">
            {saving === "skip" ? <Spinner className="size-4" /> : <SkipForward className="size-[18px]" aria-hidden="true" />}
            <span className="hidden sm:inline">跳过</span>
          </Button>
          <Menu
            label="练习选项"
            items={[
              { label: "暂停，稍后继续", icon: <Pause />, onSelect: pauseAndLeave },
              { label: "结束本次练习", icon: <Flag />, onSelect: finishEarly, hint: "查看结果" },
            ]}
          />
        </div>
      </header>

      <main ref={mainRef} className="mx-auto max-w-3xl px-4 pt-6 pb-48 sm:px-6 sm:pt-10">
        {viewed ? (
          <ReviewedArticle
            key={`review-${viewed.id}`}
            dir={stepDir}
            item={viewed}
            position={items.indexOf(viewed) + 1}
            onKnowledge={setDrawerId}
            onNote={saveNoteLocally}
            aiReview={<AiReviewPanel enabled={aiEnabled} sessionId={session.id} itemId={viewed.id} questionId={viewed.questionId} review={viewed.aiReview} similar={SIMILAR_TYPES.includes(viewed.type)} onReview={(r) => setItems((prev) => prev.map((i) => (i.id === viewed.id ? { ...i, aiReview: r } : i)))} />}
          />
        ) : (
          <article key={current.id} className={stepDir ? "zl-swap" : undefined} style={{ ["--dir" as string]: stepDir } as React.CSSProperties}>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <TaxonomyLabel kind="topic" name={current.topicName ?? "未分类"} color={current.topicColor} />
              <Badge tone="outline">{TYPE_LABEL[current.type]}</Badge>
              {recite && <Badge tone="pine">背题</Badge>}
              <Badge tone="outline">{DIFFICULTY_LABEL[current.difficulty]}</Badge>
              {current.isNew ? <Badge>新题</Badge> : <Badge>已复习 {current.reviewCount} 次</Badge>}
              <SpeakButton key={`speak-${current.id}`} text={() => questionSpeech(current)} label="朗读题目" className="-my-1.5 ml-auto" />
            </div>
            <div className="text-xl font-semibold leading-[1.6] text-ink sm:text-2xl">
              {current.title && <h2 className="mb-4 text-2xl font-semibold">{current.title}</h2>}
              <Markdown className="prose-question">{current.prompt}</Markdown>
              {current.type === "coding" && <CodingStatement coding={current.answerKey as CodingKey} />}
            </div>

            {recite ? (
              current.type !== "essay" && (
                <div className="mt-6">
                  <AnswerKeyView type={current.type} options={authored(current)} answerKey={current.answerKey} />
                </div>
              )
            ) : current.type === "essay" ? (
              <AnswerScratch key={`scratch-${current.id}`} item={current} onSaved={(v) => setItems((prev) => prev.map((i) => (i.id === current.id ? { ...i, ...v } : i)))} />
            ) : current.type === "design" ? (
              // Drawn until the answer shows; then it is what the key points are compared with.
              (!revealed || current.response) && (
                <div className="mt-6">
                  <DesignPractice
                    key={`design-${current.id}-${revealed}`}
                    itemId={current.id}
                    draftKey={designDraftKey(current)}
                    value={((!revealed && responses[current.id]) || current.response) as DesignResponse | null}
                    onChange={(r) => setResponses((prev) => ({ ...prev, [current.id]: r }))}
                    done={revealed}
                  />
                </div>
              )
            ) : current.type === "coding" ? (
              <div className="mt-6">
                <CodingPractice
                  key={`coding-${current.id}`}
                  sessionId={session.id}
                  item={current}
                  judge={judge}
                  value={codeFor(current)}
                  onChange={(v) => setResponses((prev) => ({ ...prev, [current.id]: { kind: "code", code: v.code, language: v.language } }))}
                  viewedAnswer={!!viewedAnswer[current.id]}
                  accepted={!!accepted[current.id]}
                  rateRequest={() => ({ requestId: requestIdFor(current.id), expectedStateVersion: current.stateVersion })}
                  elapsedMs={() => watch.read()}
                  onAccepted={(rated, attempts) => codingAccepted(current, rated, attempts)}
                  onSelfAssess={() => {
                    setSelfAssessFor(current.id);
                    void submitAnswer({ kind: "code", ...codeFor(current) });
                  }}
                  onError={(message, retryable) => setError({ message, retryable })}
                  aiEnabled={aiEnabled}
                />
              </div>
            ) : (
              <div className="mt-6">
                <AnswerInput
                  key={`answer-${current.id}`}
                  idPrefix={`p-${current.id}`}
                  question={answerShape(current.type, current.options, current.answerKey, current.authoredOrder)}
                  value={responseFor(current)}
                  onChange={(r) => {
                    setResponses((prev) => ({ ...prev, [current.id]: r }));
                    // Single choice and true / false: choosing is answering.
                    if (instant) void submitAnswer(r);
                  }}
                  disabled={checking}
                  reveal={revealed && objective ? { key: current.answerKey, celebrate: !checks[current.id]?.replayed } : undefined}
                />
              </div>
            )}

            {revealed && checks[current.id] && checks[current.id].correct !== null && (
              <AnswerFeedback correct={checks[current.id].correct} score={checks[current.id].score} seed={current.id} streak={streak} broke={broke} animate={!checks[current.id].replayed} />
            )}
            {revealed && objective && checks[current.id]?.correct === false && (
              <AiReviewPanel key={`ai-review-${current.id}`} enabled={aiEnabled} sessionId={session.id} itemId={current.id} questionId={current.questionId} review={current.aiReview} onReview={(r) => setItems((prev) => prev.map((i) => (i.id === current.id ? { ...i, aiReview: r } : i)))} />
            )}

            {revealed && !recite && (isWritten(current.type) || current.type === "coding") && (
              <AiPanel enabled={aiEnabled} feedback={ai[current.id] ?? null} busy={aiBusy} onRequest={requestAiGrade} byPoint={current.type === "design"} />
            )}

            {revealed && <AnswerSections item={current} recall={recallFor(current)} check={current.type === "design" && !recite ? { met: metPoints(current), onChange: (v) => setMet((m) => ({ ...m, [current.id]: v })) } : undefined} showFull={showFull} onShowFull={setShowFull} onKnowledge={setDrawerId} onNote={saveNoteLocally} />}

            {(prevItem || canAdvance) && <p className="mt-10 text-center text-xs text-ink-3 lg:hidden">{canAdvance ? "左滑下一题 · 右滑上一题" : "右滑查看上一题"}</p>}
            <p className={clsx("mt-10 hidden items-center gap-2 text-xs text-ink-3", !codingJudged && "lg:flex")}>
              <Keyboard className="size-3.5" aria-hidden="true" />
              {recite ? "1 不会 · 2 模糊 · 3 熟悉 · ← 上一题 · S 跳过" : instant ? "A–J 选择即提交 · → 下一题 · ← 上一题 · S 跳过" : objective ? "A–J 选择 · 空格 提交 · → 下一题 · ← 上一题 · S 跳过" : "空格 查看要点 · 1 不会 · 2 模糊 · 3 熟悉 · ← 上一题 · S 跳过"}
            </p>
          </article>
        )}
      </main>

      {/* Sticky action area, above the safe area / soft keyboard. */}
      <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-20 border-t border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4" data-tour="practice-action">
          {error && (
            <Alert
              tone={error.retryable ? "error" : "warning"}
              className="mb-3"
              actions={
                error.auth ? (
                  <Link href={`/login?expired=1&next=/practice/${session.id}`} className={buttonClass("secondary", "sm")}>
                    重新登录
                  </Link>
                ) : error.reason === "SESSION_CLOSED" ? (
                  <Link href="/today" className={buttonClass("secondary", "sm")}>
                    回到今日
                  </Link>
                ) : !error.retryable ? (
                  <>
                    <Button size="sm" onClick={() => router.refresh()}>
                      刷新
                    </Button>
                    <Button size="sm" variant="ghost" onClick={skip}>
                      跳过此题
                    </Button>
                  </>
                ) : null
              }
            >
              {error.message}
              {error.retryable && "，本题停留在当前位置，可直接重试"}
            </Alert>
          )}
          {viewed ? (
            <div>
              <p className="mb-3 text-center text-sm text-ink-2" role="status">
                第 {items.indexOf(viewed) + 1} 题 ·{" "}
                {viewed.status === "rated" && viewed.rating ? `已记为「${RATING_LABEL[viewed.rating]}」` : viewed.status === "skipped" ? "已跳过" : "已从本次练习移除"}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" size="lg" disabled={!prevItem} onClick={goPrev}>
                  <ChevronLeft className="size-[18px]" aria-hidden="true" />
                  上一题
                </Button>
                <Button variant="primary" size="lg" onClick={goNext}>
                  {trail[shownIndex + 1] && trail[shownIndex + 1].id !== current.id ? "下一题" : "回到当前题"}
                  <ArrowRight className="size-[18px]" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : held && objective && current.rating ? (
            <div>
              <p className="mb-3 text-center text-sm text-ink-2" role="status">
                按作答结果记为「{RATING_LABEL[current.rating]}」· 下次复习：{describeInterval(current.previews[current.rating])}后
              </p>
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <Button variant="secondary" size="lg" disabled={!prevItem} onClick={goPrev}>
                  <ChevronLeft className="size-[18px]" aria-hidden="true" />
                  上一题
                </Button>
                <Button variant="primary" size="lg" onClick={nextQuestion}>
                  {closeAfterHold ? "查看本次结果" : "下一题"}
                  <ArrowRight className="size-[18px]" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : codingJudged ? (
            accepted[current.id] ? (
              <div>
                <p className="mb-3 text-center text-sm text-ink-2" role="status">
                  {accepted[current.id].attempts > 0 && <CheckCircle2 className="mr-1 inline size-4 -translate-y-px text-good" aria-hidden="true" />}
                  {accepted[current.id].attempts ? `第 ${accepted[current.id].attempts} 次提交通过` : "已放弃本题"} · 已记为「{RATING_LABEL[accepted[current.id].rating]}」· 下次复习：
                  {describeInterval(current.previews[accepted[current.id].rating])}后
                </p>
                <div className="grid grid-cols-[auto_1fr] gap-2">
                  <Button variant="secondary" size="lg" disabled={!prevItem} onClick={goPrev}>
                    <ChevronLeft className="size-[18px]" aria-hidden="true" />
                    上一题
                  </Button>
                  <Button variant="primary" size="lg" onClick={nextQuestion}>
                    {closeAfterHold ? "查看本次结果" : "下一题"}
                    <ArrowRight className="size-[18px]" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                <p className="mb-3 text-center text-xs text-ink-3">
                  {(current.caseCount ?? 0) === 0
                    ? "这道题没有测试用例：提交代码后对照参考答案自评"
                    : viewedAnswer[current.id]
                      ? "已查看参考答案：之后通过记为「不会」"
                      : "提交次数不限；通过全部测试后自动记录掌握程度"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="lg"
                    disabled={revealed}
                    onClick={() => {
                      setRevealedFor(current.id);
                      setViewedAnswer((v) => ({ ...v, [current.id]: true }));
                    }}
                  >
                    <Eye className="size-[18px]" aria-hidden="true" />
                    看参考答案
                  </Button>
                  <Button variant="ghost" size="lg" loading={saving === "again"} disabled={!!saving} onClick={giveUp}>
                    放弃本题
                  </Button>
                </div>
              </div>
            )
          ) : !revealed ? (
            isWritten(current.type) ? (
              <Button variant="primary" size="lg" className="w-full" onClick={revealWritten}>
                <Eye className="size-[18px]" aria-hidden="true" />
                确认，查看要点
              </Button>
            ) : instant ? (
              <p className="flex h-12 items-center justify-center gap-2 text-sm text-ink-3" role="status">
                {checking ? <Spinner className="size-4" /> : <Send className="size-4" aria-hidden="true" />}
                {checking ? "正在判分…" : current.type === "judge" ? "选择「正确」或「错误」即提交" : "点选一个选项即提交"}
              </p>
            ) : (
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                loading={checking}
                disabled={objective && !isAnswered(responseFor(current))}
                onClick={() => void submitAnswer()}
              >
                {current.type === "coding" ? <Code2 className="size-[18px]" aria-hidden="true" /> : <Send className="size-[18px]" aria-hidden="true" />}
                {current.type === "coding" ? "提交代码，查看参考" : "提交答案"}
              </Button>
            )
          ) : objective ? (
            // Answered before automatic rating (or the rating did not save): record it now.
            <Button variant="primary" size="lg" className="w-full" loading={checking} onClick={() => void submitAnswer()}>
              记录结果，下一题
              <ArrowRight className="size-[18px]" aria-hidden="true" />
            </Button>
          ) : (
            <div>
              <p className="mb-3 text-center text-xs text-ink-3">{recite ? "看完答案，这道题你记得多少？" : "对照要点，诚实地评估自己"}</p>
              {current.previews.hard === current.previews.good && (
                <p className="mb-3 -mt-1 text-center text-2xs text-ink-3">
                  「模糊」与「熟悉」这次的间隔相同；区别在之后：熟悉会逐级拉长间隔，模糊会从头开始。
                </p>
              )}
              <TourTrigger tour={RATE_TOUR} delay={500} />
              <RatingButtons
                onRate={rate}
                saving={saving === "skip" ? null : saving}
                previews={current.previews}
                disabled={saving === "skip"}
                suggested={checks[current.id]?.suggested ?? ai[current.id]?.suggestion ?? recallFor(current)?.suggested ?? metSuggestion(current)}
              />
              {error?.retryable && (
                <p className="mt-2 text-center text-xs text-ink-3">重试会沿用同一个请求标识，不会重复记录</p>
              )}
            </div>
          )}
        </div>
      </div>

      {drawerId && <KnowledgeDrawer id={drawerId} onClose={() => setDrawerId(null)} />}
    </div>
  );
}

/** A finished question of this session, read-only: the answer given, its grade, rating and the explanation. */
/** Options as authored, so the letters match the explanation. */
function authored(item: SessionItemView) {
  if (!item.options || !item.authoredOrder) return item.options;
  const pos = new Map(item.authoredOrder.map((id, i) => [id, i]));
  return [...item.options].sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
}

function ReviewedArticle({
  item,
  position,
  onKnowledge,
  onNote,
  aiReview,
  dir,
}: {
  item: SessionItemView;
  position: number;
  /** Slide in from this side (1: from the right, -1: from the left). */
  dir?: number;
  onKnowledge: (id: string) => void;
  onNote: (questionId: string, body: string) => void;
  /** Shown when the answer was wrong (or self-rated 不会 / 模糊 with an answer written). */
  aiReview: React.ReactNode;
}) {
  const wrong = !!item.response && (item.isCorrect === false || (item.isCorrect === null && (item.rating === "again" || item.rating === "hard")));
  const [full, setFull] = useState(false);
  const r = item.response;
  return (
    <article className={dir ? "zl-swap" : "animate-reveal"} style={dir ? ({ ["--dir" as string]: dir } as React.CSSProperties) : undefined} aria-label={`第 ${position} 题（回顾）`}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone="warning">回顾 · 第 {position} 题</Badge>
        <TaxonomyLabel kind="topic" name={item.topicName ?? "未分类"} color={item.topicColor} />
        <Badge tone="outline">{TYPE_LABEL[item.type]}</Badge>
        <Badge tone="outline">{DIFFICULTY_LABEL[item.difficulty]}</Badge>
      </div>
      <div className="text-xl font-semibold leading-[1.6] text-ink sm:text-2xl">
        {item.title && <h2 className="mb-4 text-2xl font-semibold">{item.title}</h2>}
        <Markdown className="prose-question">{item.prompt}</Markdown>
        {item.type === "coding" && <CodingStatement coding={item.answerKey as CodingKey} />}
      </div>
      {isObjective(item.type) ? (
        <div className="mt-6">
          <AnswerInput
            idPrefix={`r-${item.id}`}
            question={answerShape(item.type, item.options, item.answerKey, item.authoredOrder)}
            value={r ?? null}
            onChange={() => {}}
            disabled
            reveal={r ? { key: item.answerKey } : undefined}
          />
        </div>
      ) : r?.kind === "code" ? (
        <div className="mt-6">
          <h3 className="mb-2 text-meta font-semibold tracking-wide text-ink-3">我的代码{r.language ? ` · ${r.language}` : ""}</h3>
          <pre className="max-h-80 overflow-auto rounded-2xl bg-code-bg p-4 font-mono text-meta leading-relaxed text-white/85">{r.code}</pre>
        </div>
      ) : r?.kind === "design" ? (
        <div className="mt-6">
          <DesignAnswer value={r} />
        </div>
      ) : r?.kind === "text" && r.text.trim() ? (
        <div className="mt-6 rounded-2xl border border-line bg-surface p-5">
          <h3 className="mb-2 text-meta font-semibold tracking-wide text-ink-3">我的回答</h3>
          <p className="text-body whitespace-pre-wrap text-ink-2">{r.text}</p>
        </div>
      ) : null}
      {item.status === "skipped" && <p className="mt-6 text-sm text-ink-3">这道题已跳过，没有作答</p>}
      {item.isCorrect !== null && <AnswerFeedback correct={item.isCorrect} score={item.score} seed={item.id} animate={false} />}
      {wrong && aiReview}
      <AnswerSections
        item={item}
        recall={item.type === "essay" && r?.kind === "text" ? checkRecall(r.text, item.keyPointsMd) : null}
        showFull={full}
        onShowFull={() => setFull(true)}
        onKnowledge={onKnowledge}
        onNote={onNote}
      />
    </article>
  );
}

/** Key points, full explanation, pitfalls, the saved answer and linked knowledge of a revealed question. */
function AnswerSections({
  item,
  recall,
  check,
  showFull,
  onShowFull,
  onKnowledge,
  onNote,
}: {
  item: SessionItemView;
  recall: RecallCheck | null;
  /** 系统设计题: the key points as a list to tick. */
  check?: { met: boolean[]; onChange: (met: boolean[]) => void };
  showFull: boolean;
  onShowFull: () => void;
  onKnowledge: (id: string) => void;
  onNote: (questionId: string, body: string) => void;
}) {
  const hasKeyPoints = item.keyPointsMd.trim().length > 0;
  const source = { title: item.title?.trim() || mdToPlain(item.prompt, 60), topic: item.topicName ?? "", tags: item.tags.map((t) => t.name), knowledgeIds: item.knowledge.map((k) => k.id) };
  return (
    // The parts of the answer arrive one after another (top first), not as one block.
    <PickText source={source}>
    <section className="zl-cascade mt-8 space-y-6" aria-live="polite">
      {recall && <RecallPanel check={recall} />}
      <SpeakButton text={() => answerSpeech({ ...item, options: authored(item) }, showFull)} label="朗读答案" short="朗读答案" className="-mb-3 -ml-3" />
      {check ? (
        <PointCheck points={keyPoints(item.keyPointsMd)} {...check} />
      ) : hasKeyPoints && (
        <div className="rounded-2xl border border-pine/15 bg-surface p-5 shadow-soft sm:p-6">
          <h2 className="mb-3 text-meta font-semibold tracking-wide text-pine">核心要点</h2>
          <Markdown>{item.keyPointsMd}</Markdown>
        </div>
      )}
      {item.type === "design" && <AnswerKeyView type={item.type} options={null} answerKey={item.answerKey} />}
      {repeatsBoard(item) ? null : hasKeyPoints && !showFull ? (
        <button
          type="button"
          onClick={onShowFull}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong text-sm font-medium text-ink-2 transition-colors hover:border-pine/40 hover:text-pine"
        >
          展开完整解析
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      ) : (
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
          <h2 className="mb-3 text-meta font-semibold tracking-wide text-ink-3">完整解析</h2>
          <Markdown>{item.answerMd}</Markdown>
        </div>
      )}
      {item.pitfallsMd.trim() && (
        <div className="rounded-2xl border border-hard/15 bg-hard-soft/60 p-5 sm:p-6">
          <h2 className="mb-3 text-meta font-semibold tracking-wide text-hard">易错提醒</h2>
          <Markdown>{item.pitfallsMd}</Markdown>
        </div>
      )}
      {item.personalAnswerMd.trim() && (
        <Disclosure className="rounded-2xl border border-line bg-surface p-5 sm:p-6" summaryClassName="text-meta font-semibold tracking-wide text-ink-3" summary={<>我之前保存的回答</>}>
          <Markdown className="mt-3">{item.personalAnswerMd}</Markdown>
        </Disclosure>
      )}
      <QuestionNote key={`note-${item.questionId}`} questionId={item.questionId} initial={item.note} onSaved={(body) => onNote(item.questionId, body)} />
      {item.knowledge.length > 0 && (
        <div>
          <h2 className="mb-2 text-meta font-semibold tracking-wide text-ink-3">关联知识</h2>
          <div className="flex flex-wrap gap-2">
            {item.knowledge.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => onKnowledge(k.id)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm text-ink-2 transition-colors hover:border-pine/30 hover:text-pine"
              >
                <BookOpen className="size-4" aria-hidden="true" />
                {k.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
    </PickText>
  );
}

/**
 * 默写对照: the key points, each marked by how much of it the answer written beforehand covers
 * (covered / touched on / missed), with a short meter. Words are compared, not meanings, so it is
 * a hint for the self-rating, not a grade.
 */
function RecallPanel({ check }: { check: RecallCheck }) {
  const pct = Math.round(check.score * 100);
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-meta font-semibold tracking-wide text-ink-3">默写对照</h2>
        <span className="text-sm text-ink-2">
          覆盖 <span className="tabular font-semibold text-pine">{check.covered}</span> / {check.points.length} 个要点
        </span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
        <div className="zl-recall-meter h-full w-full origin-left rounded-full bg-gradient-to-r from-jade to-pine" style={{ ["--fill" as string]: Math.max(0.04, check.score) }} />
      </div>
      <ul className="zl-cascade mt-4 space-y-2.5">
        {check.points.map((p, i) => (
          <li key={i} className="flex items-start gap-2.5 text-body leading-relaxed">
            <PointMark status={p.status} />
            <span className={p.status === "missed" ? "text-ink-2" : "text-ink"}>{p.text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-ink-3">{pct >= 75 ? "要点基本都写到了。" : "没写到的要点值得多看一眼。"}按字词比对，不理解语义，自评仍由你决定。</p>
    </div>
  );
}

/** 系统设计题: the key points, ticked by the learner for what their design meets; the share suggests the rating. */
function PointCheck({ points, met, onChange }: { points: string[]; met: boolean[]; onChange: (met: boolean[]) => void }) {
  return (
    <div className="rounded-2xl border border-pine/15 bg-surface p-5 shadow-soft sm:p-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-meta font-semibold tracking-wide text-pine">核心要点</h2>
        <span className="text-sm text-ink-2" role="status">
          做到 <span className="tabular font-semibold text-pine">{met.filter(Boolean).length}</span> / {points.length}
        </span>
      </div>
      <ul className="space-y-1">
        {points.map((p, i) => (
          <li key={i}>
            <Checkbox checked={!!met[i]} onChange={(on) => onChange(points.map((_, k) => (k === i ? on : !!met[k])))} label={p} />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-3">勾选你的设计做到了的要点，会据此建议自评。已先按字词或 AI 点评勾选，请自己核对。</p>
    </div>
  );
}

/** A design kept as a draft on this device (as JSON), if it is still a valid one. */
function designDraft(raw: string | null | undefined): DesignResponse | null {
  try {
    const r = responseSchema.safeParse(JSON.parse(raw ?? "null"));
    return r.success && r.data.kind === "design" ? r.data : null;
  } catch {
    return null;
  }
}

/** Answering a 系统设计题: the board and the explanation, kept as a draft on this device. */
function DesignPractice({ itemId, draftKey: key, value, onChange, done }: { itemId: string; draftKey: string; value: DesignResponse | null; onChange: (r: DesignResponse) => void; done: boolean }) {
  const stored = useStoredDraft(key);
  const [saved, setSaved] = useState<boolean | null>(null);
  const shown = value ?? designDraft(stored);
  return (
    <>
      <AnswerInput
        idPrefix={`p-${itemId}`}
        question={answerShape("design", null, null)}
        value={shown}
        onChange={(r) => {
          if (r.kind !== "design") return;
          onChange(r);
          if (isAnswered(r)) setSaved(writeDraft(key, JSON.stringify(r)));
          else {
            clearDraft(key);
            setSaved(null);
          }
        }}
        disabled={done}
      />
      {!done && (shown || saved !== null) && (
        <p className={clsx("mt-2 text-xs", saved === false ? "text-again" : "text-ink-3")} role="status">
          {saved === false ? "浏览器未能保存本机草稿" : "本机草稿 · 确认后随练习保存"}
        </p>
      )}
    </>
  );
}

/** Optional scratch answer: kept as a device-local draft; can be saved as "我的回答". */
function AnswerScratch({ item, onSaved }: { item: SessionItemView; onSaved: (v: Partial<SessionItemView>) => void }) {
  const user = useUser();
  const key = draftKey(user.id, `practice-answer:${item.questionId}`);
  const stored = useStoredDraft(key);
  const [opened, setOpened] = useState(false);
  const [edited, setEdited] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "local" | "local-failed" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const text = edited ?? stored ?? "";
  const open = opened || !!stored;
  const shownStatus = status === "idle" && stored ? "local" : status;

  function change(v: string) {
    setEdited(v);
    setOpened(true);
    if (v.trim()) setStatus(writeDraft(key, v) ? "local" : "local-failed");
    else {
      clearDraft(key);
      setStatus("idle");
    }
  }

  function save() {
    setStatus("saving");
    startTransition(async () => {
      const res = await callAction(() => savePersonalAnswerAction(item.questionId, item.questionVersion, text));
      if (res.ok) {
        clearDraft(key);
        setStatus("saved");
        setMessage(null);
        onSaved({ questionVersion: res.data.version, personalAnswerMd: text });
      } else {
        setStatus("error");
        setMessage(res.message);
      }
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpened(true)}
        className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl px-1 text-sm text-ink-3 transition-colors hover:text-ink"
      >
        <PenLine className="size-4" aria-hidden="true" />
        {item.type === "essay" && item.keyPointsMd.trim() ? "先默写一遍（揭晓时逐条对照要点）" : "写下我的回答（可选）"}
      </button>
    );
  }
  return (
    <div className="mt-6">
      <label htmlFor={`scratch-${item.id}`} className="sr-only">
        我的回答
      </label>
      <Textarea
        id={`scratch-${item.id}`}
        value={text}
        maxLength={LIMITS.answerMax}
        onChange={(e) => change(e.target.value)}
        placeholder="先自己想一想，或口述后记下关键词…"
        className="min-h-32 text-body"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={clsx(shownStatus === "local-failed" || shownStatus === "error" ? "text-again" : "text-ink-3")} role="status">
          {shownStatus === "local" && "本机草稿 · 未同步"}
          {shownStatus === "local-failed" && "浏览器未能保存本机草稿"}
          {shownStatus === "saving" && "正在保存…"}
          {shownStatus === "saved" && "已同步为「我的回答」"}
          {shownStatus === "error" && (message ?? "保存失败")}
        </span>
        <Button size="sm" variant="soft" onClick={save} disabled={!text.trim() || status === "saving" || status === "saved"}>
          保存为我的回答
        </Button>
      </div>
    </div>
  );
}
