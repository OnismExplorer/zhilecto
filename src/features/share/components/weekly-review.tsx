"use client";

import { Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { shareWeeklyAction } from "../actions";
import type { WeeklyCard } from "../types";
import { ShareDialog } from "./share-card";
import { noteStudy } from "@/features/rewards/signal";

const fmt = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
const LABELS = ["一", "二", "三", "四", "五", "六", "日"];

/** Last week at a glance (its seven days as small columns), with the card to share. */
export function WeeklyReview({ data }: { data: WeeklyCard }) {
  const [open, setOpen] = useState(false);
  const max = Math.max(...data.days, 1);
  return (
    <section className="zl-breathe relative overflow-hidden rounded-2xl border border-line bg-surface p-4 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)]" aria-labelledby="weekly-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="weekly-title" className="flex min-w-0 items-baseline gap-2 text-sm font-medium">
          上周回顾
          <span className="tabular truncate text-xs font-normal text-ink-3">
            {fmt(data.from)} – {fmt(data.to)}
          </span>
        </h2>
        <Button variant="secondary" size="sm" className="-my-1 h-8! shrink-0 px-2.5! text-xs!" onClick={() => setOpen(true)}>
          <Share2 className="size-3.5" aria-hidden="true" />
          生成周报卡片
        </Button>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <span className="font-display tabular text-numeral leading-none font-medium text-pine">{data.total}</span>
          <span className="ml-1 text-xs text-ink-3">次学习</span>
          <div className="mt-1.5 text-xs text-ink-3">
            学习 {data.activeDays} 天{data.topics[0] && ` · 主攻 ${data.topics[0].name}`}
          </div>
        </div>
        <div className="flex h-12 items-end gap-1" role="img" aria-label={data.days.map((n, i) => `周${LABELS[i]} ${n} 次`).join("，")}>
          {data.days.map((n, i) => (
            <span
              key={i}
              className={n ? "w-2 rounded-full bg-gradient-to-t from-pine to-jade" : "w-2 rounded-full bg-paper-2"}
              style={{ height: n ? `${Math.max(18, (n / max) * 100)}%` : "8px" }}
            />
          ))}
        </div>
      </div>
      <ShareDialog
        open={open}
        onClose={() => setOpen(false)}
        data={data}
        title="上周回顾"
        share={async () => {
          const res = await shareWeeklyAction();
          // Sharing the week earns points: the reward layer settles it now.
          if (res.ok) noteStudy();
          return res;
        }}
      />
    </section>
  );
}
