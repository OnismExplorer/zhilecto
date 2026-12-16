"use client";

import { clsx } from "clsx";
import { ChevronRight, Clock, Target } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { describeDuration } from "@/lib/duration";
import { resultMessage, type Accuracy } from "@/lib/metrics";
import { TYPE_LABEL, type QuestionType } from "@/lib/question-types";
import { mdToPlain } from "@/lib/plain-text";
import type { MasteryGroup } from "@/lib/mastery";
import { MasteryBoard } from "./mastery-board";

export type ReviewItem = {
  questionId: string;
  type: QuestionType;
  prompt: string;
  topicId: string | null;
  topicName: string | null;
  knowledge: { id: string; title: string }[];
  /** e.g. "部分正确 50%" or "自评：不会". */
  note: string;
};

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Counts from 0 to `to` with an ease-out curve. */
function useCountUp(to: number, ms = 1200) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) {
      const t = setTimeout(() => setV(to), 0);
      return () => clearTimeout(t);
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return v;
}

/** A short burst of jade and pine fragments (the logo's diamonds) for great results. */
function Celebration() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || prefersReducedMotion()) return;
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const resize = () => {
      canvas.width = canvas.offsetWidth * dpr;
      canvas.height = canvas.offsetHeight * dpr;
    };
    resize();
    const colors = ["#8cc09a", "#2f6b50", "#a8d5a2", "#e2a93b", "#6fb3c4"];
    const parts = Array.from({ length: 90 }, () => ({
      x: canvas.width / 2,
      y: canvas.height * 0.38,
      vx: (Math.random() - 0.5) * 14 * dpr,
      vy: (-Math.random() * 13 - 4) * dpr,
      size: (4 + Math.random() * 6) * dpr,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
    let raf = 0;
    const started = performance.now();
    const frame = (now: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const life = (now - started) / 2600;
      for (const p of parts) {
        p.vy += 0.35 * dpr;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      }
      if (life < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 z-40 size-full" aria-hidden="true" />;
}

function Ring({ value }: { value: number | null }) {
  const shown = useCountUp(value === null ? 0 : value * 100);
  const r = 54;
  const c = 2 * Math.PI * r;
  const color = value === null ? "var(--line-strong)" : value >= 0.85 ? "var(--good)" : value >= 0.6 ? "var(--hard)" : "var(--again)";
  return (
    <div className="relative size-40">
      <svg viewBox="0 0 128 128" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="64" cy="64" r={r} fill="none" stroke="var(--paper-2)" strokeWidth="10" />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display tabular text-numeral leading-none font-medium">{value === null ? "—" : Math.round(shown)}</span>
        <span className="mt-1 text-xs text-ink-3">{value === null ? "无计分题" : "正确率 %"}</span>
      </div>
    </div>
  );
}

export function ResultReport({
  title,
  subtitle,
  accuracy,
  elapsedMs,
  seed,
  wrong,
  extra,
  actions,
  children,
  unanswered = 0,
  mastery,
  onOpenWrong,
}: {
  title: string;
  subtitle: ReactNode;
  accuracy: Accuracy;
  elapsedMs: number | null;
  seed: string;
  wrong: ReviewItem[];
  extra?: ReactNode;
  actions: ReactNode;
  /** Rendered below the actions (e.g. the full question-by-question review). */
  children?: ReactNode;
  /** Questions left blank (exams): scored as wrong, not added to the wrong-answer book. */
  unanswered?: number;
  /** Accuracy by topic and tag (see MasteryBoard). */
  mastery?: { topics: MasteryGroup[]; tags: MasteryGroup[] };
  /** Opens a wrong question in this session's / exam's own review (wrong answers only). */
  onOpenWrong?: (questionId: string) => void;
}) {
  const blank = unanswered > 0 && unanswered >= accuracy.answered;
  const msg = blank
    ? { title: "这次没有作答", text: "交卷时所有题目都是空白的，所以不计入错题本，也不代表你不会，准备好了再来一次" }
    : resultMessage(accuracy.accuracy, seed);
  const great = (accuracy.accuracy ?? 0) >= 0.9 && accuracy.answered >= 3;

  return (
    <main className="min-h-dvh bg-paper px-4 py-10 sm:py-14">
      {great && <Celebration />}
      <div className="mx-auto w-full max-w-2xl">
        <div className="flex flex-col items-center text-center animate-reveal">
          <Ring value={blank ? null : accuracy.accuracy} />
          <h1 className="mt-6 text-title font-semibold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-body text-ink-3">{subtitle}</p>
          <div className="mt-6 max-w-md animate-pop rounded-2xl border border-pine/15 bg-pine-soft/60 px-5 py-4" style={{ animationDelay: "500ms" }}>
            <div className="text-sm font-semibold text-pine">{msg.title}</div>
            <p className="mt-1 text-body leading-relaxed text-ink-2">{msg.text}</p>
          </div>
        </div>

        <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
          {[
            ["答对", accuracy.correct],
            ["部分正确", accuracy.partial],
            ["答错", accuracy.wrong],
            ["用时", elapsedMs === null ? "—" : describeDuration(elapsedMs)],
          ].map(([label, value]) => (
            <div key={label as string} className="bg-surface px-4 py-3">
              <dt className="flex items-center gap-1 text-xs text-ink-3">
                {label === "用时" && <Clock className="size-3" aria-hidden="true" />}
                {label}
              </dt>
              <dd className="tabular mt-0.5 text-lg font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        {unanswered > 0 && !blank && (
          <p className="mt-2 text-center text-xs text-ink-3">其中 {unanswered} 道未作答：计入得分（按错误），但不会进入错题本</p>
        )}
        {accuracy.selfAssessed > 0 && (
          <p className="mt-2 text-center text-xs text-ink-3">其中 {accuracy.selfAssessed} 道问答 / 编程题按自评折算：熟悉 100%、模糊 50%、不会 0%</p>
        )}

        {extra}

        {mastery && <MasteryBoard topics={mastery.topics} tags={mastery.tags} onOpenWrong={onOpenWrong} />}

        {wrong.length > 0 && (
          <section className="mt-10">
            <h2 className="flex items-center gap-2 font-semibold">
              <Target className="size-4 text-again" aria-hidden="true" />
              复盘：{wrong.length} 道需要再看
            </h2>
            <p className="mt-1 text-meta text-ink-3">{onOpenWrong ? "点击回到本次的错题回顾，只看做错的题" : "点击查看题目与解析"}</p>
            <ol className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {wrong.map((w, i) => (
                <li key={w.questionId} className="animate-reveal" style={{ animationDelay: `${Math.min(i, 10) * 60}ms` }}>
                  {onOpenWrong ? (
                    <button type="button" onClick={() => onOpenWrong(w.questionId)} className="group flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2">
                      <WrongRow w={w} />
                      <ChevronRight className="mt-1 size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </button>
                  ) : (
                    <Link href={`/questions/${w.questionId}`} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2">
                      <WrongRow w={w} />
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        <div className={clsx("mt-10 grid gap-3", "sm:grid-cols-2")}>{actions}</div>
        {children}
      </div>
    </main>
  );
}

function WrongRow({ w }: { w: ReviewItem }) {
  return (
    <>
      <span className="mt-0.5 shrink-0">
        <Badge tone="outline">{TYPE_LABEL[w.type]}</Badge>
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-body">{mdToPlain(w.prompt, 240)}</span>
        <span className="mt-0.5 block text-xs text-again">{w.note}</span>
      </span>
    </>
  );
}
