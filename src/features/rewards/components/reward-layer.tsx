"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Portal } from "@/components/ui/overlay";
import { useOptionalUser } from "@/components/shell/user-context";
import { callAction } from "@/lib/result";
import { prefersReducedMotion } from "@/lib/motion/spring";
import { achievementByCode } from "@/features/achievements/catalog";
import { AchievementMedal } from "@/features/achievements/components/achievement-badge";
import type { RewardNote } from "@/features/points/labels";
import { settleRewardsAction } from "../actions";
import { STUDY_EVENT } from "../signal";

/** Settling on page changes at most this often (study itself settles at once). */
const NAV_EVERY_MS = 30_000;
const SHOW_MS = { points: 3200, achievement: 4600 };

const storageKey = (userId: string) => `zl:rewards-at:${userId}`;
function readAt(userId: string) {
  try {
    return localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}
function writeAt(userId: string, at: string) {
  try {
    localStorage.setItem(storageKey(userId), at);
  } catch {
    /* storage unavailable: the next check starts afresh */
  }
}

/** One settlement at a time; one asked for meanwhile runs right after. */
let busy = false;
let again: (() => void) | null = null;
let lastAt = 0;
/** Page changes settle when the last settlement is old enough. */
const settleDue = () => Date.now() - lastAt > NAV_EVERY_MS;

async function settle(userId: string, onRewards: (r: RewardNote[]) => void): Promise<void> {
  if (busy) {
    again = () => void settle(userId, onRewards);
    return;
  }
  busy = true;
  lastAt = Date.now();
  try {
    const res = await callAction(() => settleRewardsAction(readAt(userId)));
    if (res.ok) {
      writeAt(userId, res.data.at);
      if (res.data.rewards.length) onRewards(res.data.rewards);
    }
  } finally {
    busy = false;
    const next = again;
    again = null;
    next?.();
  }
}

/** A visible element that takes the coins: the glass of 今日 on a phone, 积分与商城 in the sidebar. */
function rewardTarget(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>("[data-reward-target]")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.checkVisibility?.({ visibilityProperty: true }) !== false) return el;
  }
  return null;
}

/** Coins arc from the toast into the target, which catches each with a small bounce. */
function flyCoins(from: HTMLElement, n: number) {
  const target = rewardTarget();
  if (!target || prefersReducedMotion()) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const sx = a.left + a.width / 2;
  const sy = a.top + a.height / 2;
  const ex = b.left + b.width / 2;
  const ey = b.top + b.height / 2;
  // The arc bows out sideways, away from the straight line, like something tossed.
  const cx = (sx + ex) / 2 + (ex > sx ? -1 : 1) * Math.min(160, Math.abs(ey - sy) * 0.35 + 40);
  const cy = Math.min(sy, ey) + (ey - sy) * 0.15;
  for (let i = 0; i < n; i++) {
    const coin = document.createElement("span");
    coin.className = "zl-coin zl-coin-flying";
    coin.setAttribute("aria-hidden", "true");
    document.body.appendChild(coin);
    const jitter = (i - (n - 1) / 2) * 14;
    const frames: Keyframe[] = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const x = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * (cx + jitter) + e * e * ex;
      const y = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * (cy - Math.abs(jitter)) + e * e * ey;
      frames.push({ transform: `translate(${x - 9}px, ${y - 9}px) scale(${1 - 0.45 * e}) rotateY(${t * 540}deg)`, opacity: t > 0.92 ? 0 : 1 });
    }
    const anim = coin.animate(frames, { duration: 760, delay: i * 85, fill: "both" });
    anim.onfinish = () => {
      coin.remove();
      target.removeAttribute("data-reward-hit");
      // Restarts the catch on each coin.
      void target.offsetWidth;
      target.setAttribute("data-reward-hit", "");
      if (i === n - 1) setTimeout(() => target.removeAttribute("data-reward-hit"), 520);
    };
  }
}

function RewardToast({ note, onDone }: { note: RewardNote; onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const coin = useRef<HTMLSpanElement>(null);
  const a = note.kind === "achievement" ? achievementByCode(note.code ?? "") : null;
  useEffect(() => {
    const fly = setTimeout(() => coin.current && flyCoins(coin.current, Math.min(6, Math.max(2, Math.ceil(note.delta / 2)))), 420);
    const leave = setTimeout(() => setLeaving(true), SHOW_MS[note.kind]);
    return () => {
      clearTimeout(fly);
      clearTimeout(leave);
    };
  }, [note]);
  return (
    <button
      type="button"
      onClick={() => setLeaving(true)}
      onAnimationEnd={(e) => e.animationName === "zl-reward-out" && onDone()}
      data-leaving={leaving || undefined}
      data-kind={note.kind}
      className="zl-reward pointer-events-auto flex max-w-[min(26rem,calc(100vw-2rem))] items-center gap-3 rounded-2xl py-2.5 pr-4 pl-2.5 text-left"
      aria-label={`${note.title}，积分 +${note.delta}，点按关闭`}
    >
      {a ? (
        <span className="zl-reward-medal relative">
          <AchievementMedal a={a} unlocked size="sm" />
        </span>
      ) : (
        <span ref={coin} className="zl-coin zl-coin-lg" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{note.title}</span>
        {note.detail && <span className="block truncate text-xs text-ink-3">{note.detail}</span>}
      </span>
      <span className="zl-reward-delta tabular flex shrink-0 items-center gap-1 font-display text-lg font-semibold">
        {a && <span ref={coin} className="zl-coin" aria-hidden="true" />}+{note.delta}
      </span>
    </button>
  );
}

/**
 * The moment points or an achievement are earned: a toast drops in at the top and its coins fly
 * into the glass of 今日 (or 积分与商城 on a desktop). Study settles at once (see noteStudy);
 * page changes settle at most every half minute, catching anything earned elsewhere.
 */
export function RewardLayer() {
  const user = useOptionalUser();
  const pathname = usePathname();
  const [queue, setQueue] = useState<RewardNote[]>([]);
  const userId = user?.id ?? null;

  // Page changes (and coming back to the tab).
  useEffect(() => {
    if (!userId || !settleDue()) return;
    const t = setTimeout(() => void settle(userId, (r) => setQueue((q) => [...q, ...r.filter((x) => !q.some((y) => y.id === x.id))])), 600);
    return () => clearTimeout(t);
  }, [pathname, userId]);
  useEffect(() => {
    if (!userId) return;
    const add = (r: RewardNote[]) => setQueue((q) => [...q, ...r.filter((x) => !q.some((y) => y.id === x.id))]);
    let t: ReturnType<typeof setTimeout> | undefined;
    const onStudy = () => {
      clearTimeout(t);
      t = setTimeout(() => void settle(userId, add), 350);
    };
    const onVisible = () => document.visibilityState === "visible" && settleDue() && void settle(userId, add);
    window.addEventListener(STUDY_EVENT, onStudy);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(t);
      window.removeEventListener(STUDY_EVENT, onStudy);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);

  const current = queue[0];
  return (
    <Portal>
      <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[95] flex justify-center px-4" aria-live="polite">
        {current && <RewardToast key={current.id} note={current} onDone={() => setQueue((q) => q.slice(1))} />}
      </div>
    </Portal>
  );
}

