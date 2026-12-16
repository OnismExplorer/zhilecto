"use client";

import { ArrowRight, BookOpen, Layers, Timer } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { callAction } from "@/lib/result";
import { markKnowledgeReadAction } from "../actions";
import type { QuickItem } from "../review-service";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * A light read of a few knowledge items (title, summary, first section). No ratings and no
 * countdown: the elapsed time is shown only as a reference for "about three minutes".
 */
export function QuickReview({ items }: { items: QuickItem[] }) {
  const [index, setIndex] = useState(0);
  const [queued, setQueued] = useState<Set<string>>(new Set());
  const [started] = useState(() => Date.now());
  const [elapsed, setElapsed] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const item = items[index];

  useEffect(() => {
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [started]);

  async function next(queue: boolean) {
    if (!item) return;
    setNote(null);
    // Reading is recorded best-effort; a failure only affects "recently viewed".
    const res = await callAction(() => markKnowledgeReadAction(item.id, queue));
    if (queue) {
      if (res.ok) setQueued((q) => new Set(q).add(item.id));
      else return setNote(res.message);
    }
    setIndex((i) => i + 1);
  }

  if (!items.length) {
    return (
      <EmptyState icon={<BookOpen className="size-5" />} title="知识库还是空的" actions={<Link href="/knowledge/new" className={buttonClass("primary")}>新增知识点</Link>}>
        添加几条知识点后，就可以在碎片时间里快速过一遍。
      </EmptyState>
    );
  }

  if (!item) {
    return (
      <div className="space-y-5">
        <h1 className="text-title font-semibold tracking-tight">看完了 {items.length} 条</h1>
        <p className="text-ink-3">
          用时 {fmt(elapsed)}。{queued.size ? `${queued.size} 条已加入知识卡片，复习时会优先出现。` : "需要加深记忆的内容，可以在卡片复习中自评。"}
        </p>
        <div className="flex flex-wrap gap-3">
          {queued.size > 0 && (
            <Link href="/knowledge/review" className={buttonClass("primary")}>
              <Layers className="size-4" aria-hidden="true" />
              去卡片复习
            </Link>
          )}
          <Link href="/knowledge/quick" className={buttonClass("secondary")}>
            再看一组
          </Link>
          <Link href="/today" className={buttonClass("ghost")}>
            回到今日
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-36">
      <div className="mb-6 flex items-center gap-3 text-sm text-ink-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={index} aria-label="速览进度">
          <div className="h-full rounded-full bg-jade transition-[width]" style={{ width: `${(index / items.length) * 100}%` }} />
        </div>
        <span className="tabular">
          {index + 1} / {items.length}
        </span>
        <span className="tabular inline-flex items-center gap-1" title="已用时间（仅供参考）">
          <Timer className="size-3.5" aria-hidden="true" />
          {fmt(elapsed)}
        </span>
      </div>
      <article key={item.id} className="animate-reveal">
        <div className="mb-3 flex gap-2">
          <Badge tone="pine">{item.topicName ?? "未分类"}</Badge>
          {item.starred && <Badge tone="warning">收藏</Badge>}
        </div>
        <h1 className="text-2xl font-semibold leading-snug tracking-tight sm:text-display">{item.title}</h1>
        {item.summary && <p className="mt-4 border-l-[3px] border-jade pl-4 text-lead leading-relaxed text-ink-2">{item.summary}</p>}
        {item.excerpt && (
          <div className="mt-6">
            <Markdown>{item.excerpt}</Markdown>
          </div>
        )}
        <Link href={`/knowledge/${item.id}`} className="mt-6 inline-flex items-center gap-1 text-sm text-pine hover:underline">
          阅读全文
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </article>
      <div className="pb-safe fixed inset-x-0 bottom-0 print:hidden z-20 border-t border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
          {note && <p className="mb-2 text-sm text-again">{note}</p>}
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" variant="secondary" onClick={() => next(true)} disabled={queued.has(item.id)}>
              <Layers className="size-4" aria-hidden="true" />
              加入卡片复习
            </Button>
            <Button size="lg" variant="primary" onClick={() => next(false)}>
              下一条
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
