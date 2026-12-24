"use client";

import { clsx } from "clsx";
import { ListMusic, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnswerKeyView } from "@/components/content/answer-key-view";
import { StarButton } from "@/components/content/star-button";
import { Markdown } from "@/components/markdown";
import { pauseSpeech, readSpeechPrefs, resumeSpeech, restartSentence, saveSpeechPrefs, SPEECH_RATES, startSpeech, stopSpeech } from "@/components/speech/player";
import { useSpeechState, useSpeechSupported } from "@/components/speech/speak-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented, Switch } from "@/components/ui/choice";
import { Disclosure } from "@/components/ui/disclosure";
import { ActionBar } from "@/components/ui/feedback";
import { mdToPlain } from "@/lib/plain-text";
import { answerSpeech, questionSpeech, SHOWN_ORDER } from "@/lib/speech";
import type { ListenItem } from "../service";

type Phase = "ready" | "question" | "think" | "answer" | "gap" | "done";
type Prefs = { think: number; full: boolean; loop: boolean };
const KEY = "zl:listen";
const DEFAULTS: Prefs = { think: 5, full: false, loop: false };
const THINK = [0, 3, 5, 10, 20] as const;
const GAP_MS = 1200;
const SPEECH_ID = "listen";
const PHASE_LABEL: Record<Phase, string> = { ready: "准备好了", question: "正在读题", think: "想一想", answer: "正在读答案", gap: "下一题", done: "听完了" };

/** Keeps the screen on while listening: browsers stop reading when the phone locks. */
function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null, over = false;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (l) => (over ? void l.release() : (lock = l)),
        () => {}, // Low battery, or not allowed: listening works without it.
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [on]);
}

/**
 * 听题: reads a question, leaves time to think, reads the answer and goes on with the next one.
 * Nothing is rated, so the review schedule does not change.
 */
export function ListenPlayer({ items }: { items: ListenItem[] }) {
  const supported = useSpeechSupported();
  const speech = useSpeechState();
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [playing, setPlaying] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [rate, setRate] = useState(1);
  const [left, setLeft] = useState(0);
  // The wait in progress (to think, or before the next one): it can be paused, too.
  const wait = useRef<{ timer?: ReturnType<typeof setInterval>; left: number; then: () => void } | null>(null);
  const now = useRef(prefs);
  useEffect(() => {
    now.current = prefs;
  }, [prefs]);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setPrefs({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") });
      } catch {
        /* the defaults */
      }
      setRate(readSpeechPrefs().rate);
    }, 0);
    return () => {
      clearTimeout(t);
      clearInterval(wait.current?.timer);
      stopSpeech(SPEECH_ID);
    };
  }, []);
  // The voice failed (no voice, not allowed): stopped, with the reason shown.
  const error = speech.id === SPEECH_ID ? speech.error : null;
  const active = playing && !error;
  useAwake(active);

  const run = useCallback((ms: number, then: () => void) => {
    clearInterval(wait.current?.timer);
    const w: NonNullable<typeof wait.current> = { left: ms, then };
    wait.current = w;
    let last = Date.now();
    setLeft(ms);
    w.timer = setInterval(() => {
      const t = Date.now();
      w.left -= t - last;
      last = t;
      setLeft(Math.max(0, w.left));
      if (w.left > 0) return;
      clearInterval(w.timer);
      wait.current = null;
      then();
    }, 100);
  }, []);

  const enter = useCallback(
    function enter(i: number, p: "question" | "answer") {
      const item = items[i];
      clearInterval(wait.current?.timer);
      wait.current = null;
      setIndex(i);
      setPhase(p);
      setPlaying(true);
      if (p === "question") {
        startSpeech(SPEECH_ID, questionSpeech(item, SHOWN_ORDER), () => {
          if (!now.current.think) return enter(i, "answer");
          setPhase("think");
          run(now.current.think * 1000, () => enter(i, "answer"));
        });
        return;
      }
      startSpeech(SPEECH_ID, answerSpeech(item, now.current.full), () => {
        const next = i + 1 < items.length ? i + 1 : now.current.loop ? 0 : null;
        if (next === null) {
          setPhase("done");
          setPlaying(false);
          return;
        }
        setPhase("gap");
        run(GAP_MS, () => enter(next, "question"));
      });
    },
    [items, run],
  );

  function toggle() {
    if (phase === "ready" || phase === "done") return enter(phase === "done" ? 0 : index, "question");
    if (error) return enter(index, phase === "answer" ? "answer" : "question");
    if (playing) {
      setPlaying(false);
      if (wait.current) clearInterval(wait.current.timer);
      else pauseSpeech();
      return;
    }
    setPlaying(true);
    if (wait.current) run(wait.current.left, wait.current.then);
    else resumeSpeech();
  }
  /** To another item: read from its start when playing, otherwise only shown. */
  function jump(i: number) {
    if (i < 0 || i >= items.length) return;
    if (playing || phase === "done") return enter(i, "question");
    clearInterval(wait.current?.timer);
    wait.current = null;
    stopSpeech(SPEECH_ID);
    setIndex(i);
    setPhase("ready");
  }
  function save(next: Partial<Prefs>) {
    const p = { ...prefs, ...next };
    setPrefs(p);
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch {
      /* storage unavailable */
    }
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || el.closest?.("input, textarea, select, button, a, [role=radio], [role=switch], [role=dialog], [role=listbox]")) return;
      if (e.key === " ") {
        e.preventDefault();
        toggle();
      } else if (e.key === "ArrowRight") jump(index + 1);
      else if (e.key === "ArrowLeft") jump(index - 1);
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  if (!supported) {
    return (
      <Alert tone="warning" title="这个浏览器不能朗读">
        请换用 Safari、Chrome 或 Edge 打开。微信里可以点右上角，选择「在浏览器中打开」。
      </Alert>
    );
  }

  const item = items[index];
  const answered = phase === "answer" || phase === "gap" || phase === "done";
  const short = item.keyPointsMd.trim();
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0 space-y-4">
        <div className="flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-wash-3" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={index + 1} aria-label="听题进度">
            <div className="h-full rounded-full bg-pine transition-[width] duration-300" style={{ width: `${((index + 1) / items.length) * 100}%` }} />
          </div>
          <span className="tabular text-sm text-ink-2">
            {index + 1} / {items.length}
          </span>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <article key={item.id} className="animate-reveal rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-7" aria-label={`第 ${index + 1} 题`}>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Badge tone="outline">{item.label}</Badge>
            <Badge tone="pine">{item.topicName ?? "未分类"}</Badge>
            <span className="ml-auto">
              <StarButton key={item.id} kind={item.kind} id={item.id} starred={item.starred} compact />
            </span>
          </div>
          <div className="text-xl leading-relaxed font-semibold">
            {item.title.trim() && <h2 className="mb-3">{item.title}</h2>}
            <Markdown className="prose-question">{item.prompt}</Markdown>
          </div>
          {!!item.options?.length && item.type !== "judge" && (
            <div className="mt-5">
              <AnswerKeyView type={item.type} options={item.options} answerKey={item.answerKey} hideKey={!answered} />
            </div>
          )}
          {phase === "think" && (
            <div className="mt-6">
              <p className="text-sm text-ink-2">
                先自己想一想，<span className="tabular font-semibold text-ink">{Math.ceil(left / 1000)}</span> 秒后读答案
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
                <div className="h-full origin-left rounded-full bg-jade" style={{ width: `${(left / (Math.max(prefs.think, 1) * 1000)) * 100}%` }} />
              </div>
              <Button size="sm" variant="ghost" className="mt-2 -ml-2" onClick={() => enter(index, "answer")}>
                现在就听答案
              </Button>
            </div>
          )}
          {answered && (
            <div className="animate-reveal mt-6 border-t border-line pt-5">
              <h3 className="mb-2 text-meta font-semibold tracking-wide text-pine">{prefs.full || !short ? "答案" : "要点"}</h3>
              {short && <Markdown>{item.keyPointsMd}</Markdown>}
              {(prefs.full || !short) && <Markdown className={short ? "mt-4" : undefined}>{item.answerMd}</Markdown>}
              <Link href={`/${item.kind === "question" ? "questions" : "knowledge"}/${item.id}`} className="mt-4 inline-block text-sm text-pine hover:underline">
                {item.kind === "question" ? "打开题目详情" : "打开知识点详情"}
              </Link>
            </div>
          )}
        </article>
        <ActionBar
          summary={
            <span role="status">
              {!playing && phase !== "ready" && phase !== "done" ? "已暂停" : PHASE_LABEL[phase]}
            </span>
          }
        >
          <Button variant="ghost" size="sm" aria-label="上一题" disabled={index === 0} onClick={() => jump(index - 1)}>
            <SkipBack className="size-4" aria-hidden="true" />
          </Button>
          <Button variant="primary" onClick={toggle} className="min-w-28">
            {active ? <Pause className="size-4 fill-current" aria-hidden="true" /> : phase === "done" ? <RotateCcw className="size-4" aria-hidden="true" /> : <Play className="size-4 fill-current" aria-hidden="true" />}
            {active ? "暂停" : phase === "ready" ? "开始听" : phase === "done" ? "再听一遍" : "继续"}
          </Button>
          <Button variant="ghost" size="sm" aria-label="下一题" disabled={index === items.length - 1} onClick={() => jump(index + 1)}>
            <SkipForward className="size-4" aria-hidden="true" />
          </Button>
        </ActionBar>
      </div>

      <aside className="space-y-4 self-start">
        <section className="space-y-5 rounded-2xl border border-line bg-surface p-5" aria-label="听题设置">
          <div>
            <p className="mb-2 text-sm font-medium">思考时间（秒）</p>
            <Segmented aria-label="思考时间（秒）" size="sm" full value={String(prefs.think)} onChange={(v) => save({ think: Number(v) })} options={THINK.map((n) => ({ value: String(n), label: n ? String(n) : "无" }))} />
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">语速（倍）</p>
            <Segmented
              aria-label="语速（倍）"
              size="sm"
              full
              value={String(rate)}
              onChange={(v) => {
                setRate(Number(v));
                saveSpeechPrefs({ ...readSpeechPrefs(), rate: Number(v) });
                restartSentence();
              }}
              options={SPEECH_RATES.map((n) => ({ value: String(n), label: String(n) }))}
            />
          </div>
          <Switch checked={prefs.full} onChange={(full) => save({ full })} label="读完整解析" description="关闭时有要点就只读要点。" />
          <Switch checked={prefs.loop} onChange={(loop) => save({ loop })} label="循环播放" />
          <p className="text-xs leading-relaxed text-ink-3">
            播放时屏幕保持常亮；锁屏或切到别的应用后，多数手机会停止朗读。只听不评分，不影响复习安排。
            <Link href="/manage/settings/appearance#speech" className="text-pine hover:underline">
              换一个声音
            </Link>
          </p>
        </section>
        <Disclosure
          className="rounded-2xl border border-line bg-surface"
          summaryClassName="w-full px-5 py-4 text-sm font-medium"
          summary={
            <span className="inline-flex items-center gap-2">
              <ListMusic className="size-4 text-ink-3" aria-hidden="true" />
              播放列表（{items.length}）
            </span>
          }
        >
          <ol className="max-h-96 divide-y divide-line overflow-y-auto border-t border-line">
            {items.map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => jump(i)} aria-current={i === index ? "true" : undefined} className={clsx("flex w-full items-baseline gap-2 px-5 py-2.5 text-left text-sm hover:bg-surface-2", i === index ? "font-medium text-pine" : "text-ink-2")}>
                  <span className="tabular w-6 shrink-0 text-xs text-ink-3">{i + 1}</span>
                  <span className="min-w-0 truncate">{x.title.trim() || mdToPlain(x.prompt, 60)}</span>
                </button>
              </li>
            ))}
          </ol>
        </Disclosure>
      </aside>
    </div>
  );
}
