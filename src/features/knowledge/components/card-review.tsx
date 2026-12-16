"use client";

import { ChevronDown, Eye, Layers } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/markdown";
import { RatingButtons } from "@/components/content/rating-buttons";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { callAction } from "@/lib/result";
import { RATING_LABEL, type Rating } from "@/lib/review/scheduler";
import { describeDue } from "@/lib/time";
import { rateKnowledgeCardAction } from "../actions";
import { noteStudy } from "@/features/rewards/signal";

type Card = {
  id: string;
  title: string;
  summary: string;
  bodyMd: string;
  topicName: string | null;
  isNew: boolean;
  stateVersion: number;
  reviewCount: number;
  dueAt: string | null;
  previews: Record<Rating, number>;
};

/** Recall from the title, reveal, rate. Progress is saved per card; the queue is rebuilt on return. */
export function CardReview({ cards, timezone }: { cards: Card[]; timezone: string }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [fullBody, setFullBody] = useState(false);
  const [saving, setSaving] = useState<Rating | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<{ title: string; rating: Rating; nextDueAt: string }[]>([]);
  const requestIds = useRef(new Map<string, string>());
  const card = cards[index];

  async function rate(rating: Rating) {
    if (!card || saving) return;
    setSaving(rating);
    setError(null);
    const key = `${card.id}:${rating}`;
    const requestId = requestIds.current.get(key) ?? crypto.randomUUID();
    requestIds.current.set(key, requestId);
    const res = await callAction(() =>
      rateKnowledgeCardAction({ knowledgeId: card.id, rating, requestId, expectedStateVersion: card.stateVersion }),
    );
    setSaving(null);
    if (!res.ok) return setError(`${res.message}${res.code === "ERROR" ? " 可以直接重试，不会重复记录。" : ""}`);
    noteStudy();
    setResults((r) => [...r, { title: card.title, rating, nextDueAt: new Date(res.data.nextDueAt).toISOString() }]);
    setIndex((i) => i + 1);
    setRevealed(false);
    setFullBody(false);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.key === " " && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && ["1", "2", "3"].includes(e.key)) void rate((["again", "hard", "good"] as const)[Number(e.key) - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!cards.length) {
    return (
      <EmptyState
        icon={<Layers className="size-5" />}
        title="现在没有要复习的知识卡片"
        actions={
          <Link href="/knowledge/quick" className={buttonClass("secondary")}>
            来一次 3 分钟速览
          </Link>
        }
      >
        到期的卡片和从未复习过的知识点会出现在这里。
      </EmptyState>
    );
  }

  if (!card) {
    return (
      <div className="space-y-6">
        <h1 className="text-title font-semibold tracking-tight">完成了 {results.length} 张卡片</h1>
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {results.map((r) => (
            <li key={r.title} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 truncate">{r.title}</span>
              <span className="shrink-0 text-ink-3">
                {RATING_LABEL[r.rating]} · 下次 {describeDue(new Date(r.nextDueAt), new Date(), timezone)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <Link href="/knowledge/review" className={buttonClass("primary")}>
            再来一组
          </Link>
          <Link href="/today" className={buttonClass("secondary")}>
            回到今日
          </Link>
        </div>
      </div>
    );
  }

  const long = card.bodyMd.length > 1500;
  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-valuemin={0} aria-valuemax={cards.length} aria-valuenow={index} aria-label="卡片进度">
          <div className="h-full rounded-full bg-pine transition-[width]" style={{ width: `${(index / cards.length) * 100}%` }} />
        </div>
        <span className="tabular text-sm text-ink-2">
          {index + 1} / {cards.length}
        </span>
      </div>
      <article key={card.id} className="animate-reveal pb-40">
        <div className="mb-3 flex flex-wrap gap-2">
          <Badge tone="pine">{card.topicName ?? "未分类"}</Badge>
          {card.isNew ? <Badge>新卡片</Badge> : <Badge>已复习 {card.reviewCount} 次</Badge>}
        </div>
        <h1 className="text-2xl font-semibold leading-snug tracking-tight sm:text-display">{card.title}</h1>
        {!revealed && <p className="mt-4 text-body text-ink-3">先在心里说出它的要点，再展开核对。</p>}
        {revealed && (
          <section className="mt-6 space-y-5 animate-reveal" aria-live="polite">
            {card.summary && <p className="border-l-[3px] border-jade pl-4 text-lead leading-relaxed text-ink-2">{card.summary}</p>}
            <div className={long && !fullBody ? "relative max-h-[420px] overflow-hidden" : undefined}>
              <Markdown>{card.bodyMd}</Markdown>
              {long && !fullBody && <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-paper to-transparent" />}
            </div>
            {long && !fullBody && (
              <button type="button" onClick={() => setFullBody(true)} className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong text-sm text-ink-2 hover:text-pine">
                展开全文
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
            )}
            <Link href={`/knowledge/${card.id}`} className="text-sm text-pine hover:underline">
              打开知识点详情
            </Link>
          </section>
        )}
      </article>
      <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-20 border-t border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
          {error && (
            <Alert tone="error" className="mb-3">
              {error}
            </Alert>
          )}
          {!revealed ? (
            <button type="button" className={buttonClass("primary", "lg", "w-full")} onClick={() => setRevealed(true)}>
              <Eye className="size-[18px]" aria-hidden="true" />
              展开核对
            </button>
          ) : (
            <RatingButtons onRate={rate} saving={saving} previews={card.previews} />
          )}
        </div>
      </div>
    </div>
  );
}
