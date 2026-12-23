"use client";

import { ArrowRight, Flame, Layers, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Portal, useFocusTrap } from "@/components/ui/overlay";
import { callAction } from "@/lib/result";
import { studyPulseAction, type StudyPulse } from "@/features/engagement/checkin-actions";
import { GlassFace, levelOf, type TodayProgress } from "./today-glass";

/** What the glass says about the rest of the day. */
function nudge(count: number, goal: number) {
  if (count === 0) return "杯子还空着，学一点就有水了";
  if (count < goal) return `再学 ${goal - count} 次就灌满`;
  if (count < goal * 2) return `已经灌满，再学 ${goal * 2 - count} 次会开花`;
  return "满得冒泡了，好好休息一下吧";
}

/**
 * 今日 held down: a card that rises out of the glass with where today stands (the glass in
 * large, the streak, what is due) and the way to carry on, without leaving the page.
 */
export function TodayPeek({ progress, skin, onClose }: { progress: TodayProgress; skin?: string; onClose: () => void }) {
  const [pulse, setPulse] = useState<StudyPulse | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useFocusTrap(card, true);
  useEffect(() => {
    let live = true;
    void callAction(() => studyPulseAction()).then((res) => live && res.ok && setPulse(res.data));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      live = false;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const count = pulse?.today ?? progress.count;
  const goal = pulse?.goal ?? progress.goal;

  return (
    <Portal>
      <div className="zl-peek-scrim fixed inset-0 z-[60] md:hidden" onClick={onClose} aria-hidden="true" />
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label="今日速览"
        className="zl-peek fixed inset-x-0 z-[61] mx-auto w-[min(21rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-4 shadow-float md:hidden"
      >
        <div className="flex items-center gap-4">
          <GlassFace level={levelOf(count, goal)} full={count >= goal} bloom={count >= goal * 2} skin={skin} size="72px" active />
          <div className="min-w-0">
            <p className="text-xs text-ink-3">今日</p>
            <p className="tabular font-display text-2xl leading-tight font-medium">
              {count}
              <span className="text-sm text-ink-3"> / {goal} 次</span>
            </p>
            <p className="mt-0.5 text-xs text-ink-2">{nudge(count, goal)}</p>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div className="flex items-center gap-2 rounded-xl bg-wash-2/70 px-3 py-2">
            <Flame className="size-4 text-hard" aria-hidden="true" />
            <dt className="sr-only">连续</dt>
            <dd className="tabular">{pulse ? `连续 ${pulse.streak} 天` : <span className="inline-block h-3 w-14 animate-pulse rounded bg-wash-3" />}</dd>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-wash-2/70 px-3 py-2">
            <Layers className="size-4 text-pine" aria-hidden="true" />
            <dt className="sr-only">到期</dt>
            <dd className="tabular">{pulse ? `${pulse.due} 道到期` : <span className="inline-block h-3 w-14 animate-pulse rounded bg-wash-3" />}</dd>
          </div>
        </dl>
        <div className="mt-4 flex gap-2">
          {pulse?.open ? (
            <Link href={`/practice/${pulse.open.id}`} onClick={onClose} className={buttonClass("primary", "md", "flex-1")} data-autofocus>
              <Play className="size-4" aria-hidden="true" />
              继续练习 {pulse.open.done}/{pulse.open.total}
            </Link>
          ) : (
            <Link href="/today#start" onClick={onClose} className={buttonClass("primary", "md", "flex-1")} data-autofocus>
              <Play className="size-4" aria-hidden="true" />
              开始学习
            </Link>
          )}
          <Link href="/today" onClick={onClose} className={buttonClass("secondary", "md")}>
            今日
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </Portal>
  );
}
