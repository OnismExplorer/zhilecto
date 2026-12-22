"use client";

import { clsx } from "clsx";
import { ArrowUpRight, BookOpen, ChevronRight, FolderOpen, Hash, Target } from "lucide-react";
import Link from "next/link";
import { createContext, use, useEffect, useRef, useState, type CSSProperties } from "react";
import { useInView } from "@/lib/motion/in-view";
import { Segmented } from "@/components/ui/choice";
import { buttonClass } from "@/components/ui/button";
import { SpotlightDialog } from "@/components/ui/spotlight-dialog";
import { masteryTone, type MasteryGroup } from "@/lib/mastery";
import { mdToPlain } from "@/lib/plain-text";
import { isHexColor, labelAttrs, PALETTE_HEX, type PaletteColor } from "@/lib/taxonomy";
import { Tooltip } from "@/components/ui/tooltip";

/**
 * The words for a group's score. Graded results (and exams) speak of 正确率 and right / wrong; a set
 * rated only by oneself speaks of 掌握度 and the ratings (熟悉 1 · 模糊 0.5 · 不会 0).
 */
const WORDS = {
  accuracy: { measure: "正确率", correct: "答对", partial: "部分正确", wrong: "答错", short: "错", shortPartial: "部分", all: "全对", wrongList: "本次答错的题" },
  mastery: { measure: "掌握度", correct: "熟悉", partial: "模糊", wrong: "不会", short: "不会", shortPartial: "模糊", all: "全部熟悉", wrongList: "本次选了「不会」的题" },
} as const;
export type MasteryMeasure = keyof typeof WORDS;
const Words = createContext<(typeof WORDS)[MasteryMeasure]>(WORDS.accuracy);

const SHOWN = 6;
/** Tags are many and small: ring cards, about two rows of them before 展开. */
const SHOWN_TAGS = 12;
const TONE = {
  good: { from: "#7fbe7b", to: "var(--good)", text: "text-good", label: "掌握得不错" },
  hard: { from: "#f0cf86", to: "var(--hard)", text: "text-hard", label: "还有点模糊" },
  again: { from: "#f0a08c", to: "var(--again)", text: "text-again", label: "需要重点复习" },
  none: { from: "var(--line)", to: "var(--line-strong)", text: "text-ink-3", label: "待自评" },
} as const;

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Counts up to `to` over the fill's duration once `run` turns true. */
function useCountUp(to: number, delay: number, run = true) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (prefersReducedMotion()) {
      const t = setTimeout(() => setV(to), 0);
      return () => clearTimeout(t);
    }
    let raf = 0;
    const t = setTimeout(() => {
      const start = performance.now();
      const tick = (now: number) => {
        const p = Math.min(1, (now - start) / 1300);
        setV(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, delay);
    return () => (clearTimeout(t), cancelAnimationFrame(raf));
  }, [to, delay, run]);
  return v;
}

/**
 * How well each topic and tag went in this session or exam: a liquid bar per group (weakest
 * first) whose colour follows the score, with the percentage counting up. A group opens a
 * spotlight dialog with the knowledge items behind it (each with 查看) and its wrong questions,
 * which `onOpenWrong` takes back to the review of this session's wrong answers.
 */
export function MasteryBoard({
  topics,
  tags,
  onOpenWrong,
  measure = "accuracy",
}: {
  topics: MasteryGroup[];
  tags: MasteryGroup[];
  onOpenWrong?: (questionId: string) => void;
  measure?: MasteryMeasure;
}) {
  const w = WORDS[measure];
  const [view, setView] = useState<"topic" | "tag">("topic");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<{ group: MasteryGroup; origin: DOMRect } | null>(null);
  const [shown, setShown] = useState(false);
  const asTags = view === "tag" && tags.length > 0;
  const list = asTags ? tags : topics;
  const limit = asTags ? SHOWN_TAGS : SHOWN;
  const rows = all ? list : list.slice(0, limit);
  const openGroup = (g: MasteryGroup) => (origin: DOMRect) => (setOpen({ group: g, origin }), setShown(true));
  if (!topics.length) return null;

  return (
    <Words value={w}>
    <section className="mt-10" aria-labelledby="mastery-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="mastery-title" className="flex items-center gap-2 font-semibold">
          <Target className="size-4 text-pine" aria-hidden="true" />
          专题与标签掌握情况
        </h2>
        {tags.length > 0 && (
          <Segmented
            size="sm"
            aria-label="按专题或标签"
            value={view}
            onChange={(v) => (setView(v), setAll(false))}
            options={[
              { value: "topic", label: `专题 ${topics.length}` },
              { value: "tag", label: `标签 ${tags.length}` },
            ]}
          />
        )}
      </div>
      {asTags ? (
        // As many columns as fit cards of at least 6.25rem: three on a phone, eight or more on a wide screen.
        <ul key={view} className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-2 sm:gap-2.5">
          {rows.map((g, i) => (
            <MasteryTile key={g.key} g={g} i={i} onOpen={openGroup(g)} />
          ))}
        </ul>
      ) : (
        <ul key={view} className="space-y-2">
          {rows.map((g, i) => (
            <MasteryRow key={g.key} g={g} i={i} onOpen={openGroup(g)} />
          ))}
        </ul>
      )}
      {list.length > limit && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 w-full rounded-xl py-2 text-sm font-medium text-pine hover:bg-pine-soft/50">
          {all ? "收起" : `展开全部 ${list.length} 个`}
        </button>
      )}
      <p className="mt-2 text-xs text-ink-3">按本次{w.measure}从低到高排列，点击{asTags ? "卡片" : ""}查看关联的知识点</p>
      {open && (
        <GroupDialog
          open={shown}
          group={open.group}
          origin={open.origin}
          onClose={() => setShown(false)}
          onOpenWrong={
            onOpenWrong &&
            ((id) => {
              setShown(false);
              onOpenWrong(id);
            })
          }
        />
      )}
    </section>
    </Words>
  );
}

/** The accessible name both layouts give a group (tests and screen readers rely on it). */
const groupLabel = (g: MasteryGroup, w: (typeof WORDS)[MasteryMeasure]) =>
  `${g.kind === "topic" ? "专题" : "标签"}「${g.name}」：${g.accuracy === null ? "待自评" : `${w.measure} ${Math.round(g.accuracy * 100)}%`}，${g.total} 道题，查看关联知识点`;

/** A tag as a small card: its ring fills when it scrolls into view, the name and count below. */
function MasteryTile({ g, i, onOpen }: { g: MasteryGroup; i: number; onOpen: (origin: DOMRect) => void }) {
  const w = use(Words);
  const tone = TONE[masteryTone(g.accuracy)];
  const tile = useRef<HTMLLIElement>(null);
  const seen = useInView(tile);
  return (
    <li ref={tile} className="animate-reveal min-w-0" style={{ ["--i" as string]: Math.min(i, 12) } as CSSProperties}>
      <Tooltip content={g.name} describes={false} touch={false}>
      <button
        type="button"
        onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
        aria-label={groupLabel(g, w)}
        className="zl-press flex h-full w-full flex-col items-center gap-2.5 rounded-2xl border border-line bg-surface px-2 pt-3.5 pb-3 text-center [--press-shadow:300ms] [--press-tint:300ms] hover:-translate-y-0.5 hover:border-pine/25 hover:shadow-card"
      >
        <MiniRing value={g.accuracy} color={tone.to} delay={Math.min(i, 10) * 60} run={seen} compact />
        <span className="flex w-full min-w-0 flex-col items-center gap-1">
          {/* A long name wraps to a second line rather than losing its end (no # here: the view says these are tags). */}
          <span {...labelAttrs(g.color)} className={clsx("line-clamp-2 max-w-full rounded-md px-1.5 py-0.5 text-meta leading-snug font-medium wrap-break-word", g.color ? "bg-[var(--label-bg)] text-[var(--label-fg)]" : "bg-paper-2 text-ink-2")}>
            {g.name}
          </span>
          {/* Lines break only between the parts, never inside "错 1". */}
          <span className="flex flex-wrap justify-center gap-x-1 text-2xs leading-snug text-ink-3 tabular">
            {[`${g.total} 题`, ...outcome(g, w)].map((part, k) => (
              <span key={k} className="whitespace-nowrap">
                {k > 0 && "· "}
                {part}
              </span>
            ))}
          </span>
        </span>
      </button>
      </Tooltip>
    </li>
  );
}

function MasteryRow({ g, i, onOpen }: { g: MasteryGroup; i: number; onOpen: (origin: DOMRect) => void }) {
  const w = use(Words);
  const tone = TONE[masteryTone(g.accuracy)];
  const row = useRef<HTMLLIElement>(null);
  // The bar pours in when it scrolls into view (the board is usually below the fold).
  const seen = useInView(row);
  const pct = useCountUp(g.accuracy === null ? 0 : g.accuracy * 100, i * 110, seen);
  const Icon = g.kind === "topic" ? FolderOpen : Hash;
  return (
    <li ref={row} className="animate-reveal" style={{ ["--i" as string]: i } as CSSProperties}>
      <button
        type="button"
        onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
        aria-label={groupLabel(g, w)}
        className="group zl-press grid w-full grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left [--press-shadow:300ms] [--press-tint:300ms] hover:-translate-y-0.5 hover:border-pine/25 hover:shadow-card sm:grid-cols-[minmax(0,12rem)_1fr_auto]"
      >
        <span className="min-w-0">
          <span {...labelAttrs(g.color)} className={clsx("inline-flex max-w-full items-center gap-1.5 truncate rounded-md px-2 py-0.5 text-meta font-medium", g.color ? "bg-[var(--label-bg)] text-[var(--label-fg)]" : g.kind === "topic" ? "bg-pine-soft text-pine" : "bg-paper-2 text-ink-2")}>
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{g.name}</span>
          </span>
          <span className="mt-1 block text-2xs text-ink-3 tabular">
            {[`${g.total} 题`, ...outcome(g, w)].join(" · ")}
          </span>
        </span>
        {g.accuracy === null ? (
          <span className="relative h-3 overflow-hidden rounded-full bg-paper-2 bg-[repeating-linear-gradient(135deg,var(--line)_0_6px,transparent_6px_12px)]" aria-hidden="true" />
        ) : (
          <FillBar value={g.accuracy} index={i} from={tone.from} to={tone.to} className="h-3" />
        )}
        <span className="flex items-center gap-1">
          <span className={clsx("tabular w-12 text-right text-body font-semibold", tone.text)}>{g.accuracy === null ? "—" : `${Math.round(pct)}%`}</span>
          <ChevronRight className="size-4 text-ink-3 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </button>
    </li>
  );
}

function GroupDialog({ open, group: g, origin, onClose, onOpenWrong }: { open: boolean; group: MasteryGroup; origin: DOMRect; onClose: () => void; onOpenWrong?: (questionId: string) => void }) {
  const w = use(Words);
  const tone = TONE[masteryTone(g.accuracy)];
  const accent = g.color ? (isHexColor(g.color) ? g.color : PALETTE_HEX[g.color as PaletteColor]) : g.accuracy === null ? "var(--pine)" : tone.to;
  const kindLabel = g.kind === "topic" ? "专题" : "标签";
  const all = g.id ? `/questions?${g.kind}=${g.id}` : "/questions?topic=none";
  return (
    <SpotlightDialog
      open={open}
      onClose={onClose}
      origin={origin}
      accent={accent}
      eyebrow={`${kindLabel} · 本次 ${g.total} 道题`}
      title={g.name}
      footer={
        <Link href={all} className={buttonClass("secondary", "md")}>
          在题库中查看全部题目
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      }
    >
      <div className="animate-reveal flex items-center gap-4 rounded-2xl border border-line bg-surface-2/70 p-4" style={{ ["--i" as string]: 1 } as CSSProperties}>
        <MiniRing value={g.accuracy} color={tone.to} />
        <div className="min-w-0">
          <div className={clsx("font-semibold", tone.text)}>{g.accuracy === null ? "等你自评后计入" : tone.label}</div>
          <div className="mt-0.5 text-meta text-ink-3 tabular">
            {w.correct} {g.correct} · {w.partial} {g.partial} · {w.wrong} {g.wrong}
            {g.total > g.scored ? ` · 未计分 ${g.total - g.scored}` : ""}
          </div>
        </div>
      </div>

      <h3 className="mt-5 mb-2 text-meta font-semibold tracking-wide text-ink-3">关联的知识点</h3>
      {g.knowledge.length ? (
        <ul className="space-y-2">
          {g.knowledge.map((k, i) => (
            <li key={k.id} className="animate-reveal flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5" style={{ ["--i" as string]: i + 2 } as CSSProperties}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-pine-soft text-pine">
                <BookOpen className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{k.title}</span>
                <span className="block text-2xs text-ink-3 tabular">
                  关联本次 {k.questions} 道题{k.wrong ? ` · 其中${w.wrong} ${k.wrong} 道` : ""}
                </span>
              </span>
              <Link href={`/knowledge/${k.id}`} className={buttonClass(k.wrong ? "primary" : "secondary", "sm")} aria-label={`查看知识点「${k.title}」`}>
                查看
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-sm text-ink-3">这些题目还没有关联知识点，可以在编辑题目时关联</p>
      )}

      {g.wrongQuestions.length > 0 && (
        <>
          <h3 className="mt-5 mb-2 text-meta font-semibold tracking-wide text-ink-3">{w.wrongList}</h3>
          <ul className="space-y-1.5">
            {g.wrongQuestions.map((w, i) => (
              <li key={w.questionId} className="animate-reveal" style={{ ["--i" as string]: g.knowledge.length + i + 2 } as CSSProperties}>
                {onOpenWrong ? (
                  <button type="button" onClick={() => onOpenWrong(w.questionId)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-ink-2 hover:bg-again-soft/60 hover:text-again">
                    <span className="size-1.5 shrink-0 rounded-full bg-again" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{mdToPlain(w.prompt, 120)}</span>
                    <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                  </button>
                ) : (
                  <Link href={`/questions/${w.questionId}`} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-ink-2 hover:bg-again-soft/60 hover:text-again">
                    <span className="size-1.5 shrink-0 rounded-full bg-again" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{mdToPlain(w.prompt, 120)}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </SpotlightDialog>
  );
}

/** `compact` (the tag cards): a thinner stroke and a small % sign, so "100%" keeps clear of the ring. */
function MiniRing({ value, color, delay = 250, run = true, compact }: { value: number | null; color: string; delay?: number; run?: boolean; compact?: boolean }) {
  const pct = useCountUp(value === null ? 0 : value * 100, delay, run);
  const stroke = compact ? 4.5 : 6;
  const r = 28 - stroke / 2 - 1;
  const c = 2 * Math.PI * r;
  return (
    <span className={clsx("relative flex shrink-0 items-center justify-center", compact ? "size-[3.75rem]" : "size-14")}>
      <svg viewBox="0 0 56 56" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--paper-2)" strokeWidth={stroke} strokeDasharray={value === null ? "3 4" : undefined} />
        {pct > 0 && <circle cx="28" cy="28" r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />}
      </svg>
      {value === null ? (
        <span className="text-sm font-semibold text-ink-3">—</span>
      ) : compact ? (
        <span className="tabular flex items-baseline text-meta font-semibold">
          {Math.round(pct)}
          <span className="ml-px text-3xs font-medium text-ink-3">%</span>
        </span>
      ) : (
        <span className="tabular text-sm font-semibold">{Math.round(pct)}%</span>
      )}
    </span>
  );
}

/**
 * A bar that pours from 0 to `value` (0–1) once it scrolls into view, staggered by `index`; its
 * end glows and a band of light flows through it once full. Colours from `from` to `to`.
 */
export function FillBar({ value, index = 0, from = "#7fbe7b", to = "var(--pine)", className }: { value: number; index?: number; from?: string; to?: string; className?: string }) {
  const track = useRef<HTMLSpanElement>(null);
  const seen = useInView(track);
  const [filled, setFilled] = useState(false);
  const [done, setDone] = useState(false);
  // Filled share in percent (a sliver stays visible for any non-zero value).
  const share = Math.max(value > 0 ? 3 : 0, value * 100);
  useEffect(() => {
    if (!seen) return;
    const raf = requestAnimationFrame(() => setFilled(true));
    const t = setTimeout(() => setDone(true), 1300 + index * 110);
    return () => (cancelAnimationFrame(raf), clearTimeout(t));
  }, [seen, index]);
  return (
    <span ref={track} className={clsx("relative block overflow-hidden rounded-full bg-wash-3", className)} aria-hidden="true">
      {/* Nothing to fill at 0: the glowing end of the liquid would read as a little progress. */}
      <span
        data-filled={done || undefined}
        className={clsx("zl-liquid absolute inset-y-0 left-0 rounded-full", share === 0 && "invisible")}
        style={{ transform: `translateX(${filled ? share - 100 : -100}%)`, ["--fill" as string]: `${share}%`, ["--from" as string]: from, ["--to" as string]: to, ["--i" as string]: index } as CSSProperties}
      />
    </span>
  );
}

/** 错 / 部分 / 待自评; 全对 only when every question has a score and none was missed. */
function outcome(g: MasteryGroup, w: (typeof WORDS)[MasteryMeasure]): string[] {
  const pending = g.total - g.scored;
  const parts = [...(g.wrong ? [`${w.short} ${g.wrong}`] : []), ...(g.partial ? [`${w.shortPartial} ${g.partial}`] : []), ...(pending ? [`${pending} 待自评`] : [])];
  return parts.length ? parts : g.scored ? [w.all] : [];
}
