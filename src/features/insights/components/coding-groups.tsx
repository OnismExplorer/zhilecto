"use client";

import Link from "next/link";
import { useState } from "react";
import { Segmented } from "@/components/ui/choice";
import { aboutDuration } from "@/lib/duration";
import { attempts, type CodingGroup } from "../coding-stats";

type Dimension = "languages" | "topics" | "difficulties" | "tags";
const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: "languages", label: "语言" },
  { value: "topics", label: "专题" },
  { value: "difficulties", label: "难度" },
  { value: "tags", label: "标签" },
];
const SHOWN = 10;
const percent = (n: number) => `${Math.round(n * 100)}%`;

/** Coding questions passed of those tried, by language, topic, difficulty or tag. */
export function CodingGroups({ groups }: { groups: Record<Dimension, CodingGroup[]> }) {
  const [by, setBy] = useState<Dimension>("languages");
  const [all, setAll] = useState(false);
  const rows = groups[by];
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <div className="space-y-4">
      <Segmented
        aria-label="统计方式"
        value={by}
        onChange={(v) => {
          setBy(v);
          setAll(false);
        }}
        options={DIMENSIONS}
      />
      {rows.length ? (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <ul className="divide-y divide-line" aria-label={`按${DIMENSIONS.find((d) => d.value === by)!.label}统计`}>
            {shown.map((g, i) => (
              <li key={`${by}-${g.key}`} className="grid gap-x-6 gap-y-2 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center sm:px-5">
                <div className="min-w-0">
                  {by === "topics" ? (
                    <Link href={`/questions?topic=${g.key}&types=coding`} className="font-medium [overflow-wrap:anywhere] hover:text-pine">
                      {g.name}
                    </Link>
                  ) : (
                    <span className="font-medium [overflow-wrap:anywhere]">{g.name}</span>
                  )}
                  <p className="tabular mt-0.5 text-xs text-ink-3">
                    提交 {g.submissions} 次
                    {g.firstTry !== null && ` · 一次通过 ${percent(g.firstTry)}`}
                    {g.attemptsToPass !== null && ` · 平均 ${attempts(g.attemptsToPass)}通过`}
                    {g.medianMs !== null && ` · 用时约 ${aboutDuration(g.medianMs)}`}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="relative h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-wash-3" aria-hidden="true">
                    <span className="animate-grow absolute inset-y-0 left-0 origin-left rounded-full bg-pine" style={{ width: percent(g.solved / g.tried), animationDelay: `${80 + Math.min(i, 10) * 50}ms` }} />
                  </span>
                  <span className="tabular w-28 shrink-0 text-right text-sm">
                    <span className="font-medium">{percent(g.solved / g.tried)}</span>
                    <span className="block text-2xs text-ink-3">
                      通过 {g.solved} / {g.tried} 题
                    </span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {rows.length > SHOWN && (
            <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="w-full border-t border-line px-4 py-3 text-sm font-medium text-pine hover:bg-surface-2">
              {all ? "收起" : `展开其余 ${rows.length - SHOWN} 项`}
            </button>
          )}
        </div>
      ) : (
        <p className="rounded-2xl border border-line bg-surface px-4 py-6 text-sm text-ink-3">做过的编程题都没有标签。</p>
      )}
    </div>
  );
}
