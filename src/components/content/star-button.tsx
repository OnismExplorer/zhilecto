"use client";

import { clsx } from "clsx";
import { Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { callAction } from "@/lib/result";
import { setQuestionStarredAction } from "@/features/questions/actions";
import { setKnowledgeStarredAction } from "@/features/knowledge/actions";

/** Favorite toggle with an optimistic state; reverts and explains on failure. */
export function StarButton({ kind, id, starred, compact }: { kind: "question" | "knowledge"; id: string; starred: boolean; compact?: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(starred);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // A burst of little stars each time it is turned on (keyed so it replays).
  const [burst, setBurst] = useState(0);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        aria-pressed={on}
        disabled={pending}
        onClick={() => {
          const next = !on;
          setOn(next);
          if (next) setBurst((b) => b + 1);
          setError(null);
          start(async () => {
            const res = await callAction(() => (kind === "question" ? setQuestionStarredAction(id, next) : setKnowledgeStarredAction(id, next)));
            if (!res.ok) {
              setOn(!next);
              setError(res.message);
            } else router.refresh();
          });
        }}
        className={clsx(
          "zl-press relative inline-flex items-center justify-center gap-1.5 rounded-full border font-medium [--press-tint:300ms]",
          compact ? "size-10" : "h-11 px-4 text-body",
          on ? "border-hard/25 bg-hard-soft text-hard shadow-[0_4px_12px_-8px_var(--hard)]" : "border-line-strong bg-surface text-ink-2 shadow-[0_1px_2px_rgb(var(--shade)/0.04)] hover:border-[color-mix(in_oklab,var(--ink)_22%,var(--line-strong))] hover:bg-surface-2",
        )}
        aria-label={on ? "取消收藏" : "收藏"}
      >
        <span className="relative flex">
          <Star className={clsx("size-4 transition-transform duration-500 [transition-timing-function:var(--spring-bouncy)]", on ? "scale-115 -rotate-[18deg] fill-current" : "")} aria-hidden="true" />
          {burst > 0 && on && (
            <span key={burst} className="zl-star-burst" aria-hidden="true">
              {Array.from({ length: 7 }, (_, i) => (
                <span key={i} style={{ ["--a" as string]: `${i * (360 / 7) - 90}deg`, ["--d" as string]: `${i % 2 ? 15 : 19}px` }} />
              ))}
            </span>
          )}
        </span>
        {!compact && (on ? "已收藏" : "收藏")}
      </button>
      {error && (
        <span role="alert" className="text-xs text-again">
          {error}
        </span>
      )}
    </span>
  );
}
