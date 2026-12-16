"use client";

import { clsx } from "clsx";
import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";

/** Streak length at which the flame stops growing. */
const MAX_HEAT = 12;

/** Size, colours and embers of the flame for a streak: it grows and burns hotter as answers keep coming right. */
function flameLook(streak: number) {
  const heat = Math.min(MAX_HEAT, Math.max(2, streak));
  const t = (heat - 2) / (MAX_HEAT - 2);
  return {
    size: Math.round(20 + t * 30),
    embers: Math.min(10, Math.max(0, heat - 1)),
    glow: 4 + t * 14,
    // Warm amber → orange → deep red tips; the core turns blue-white at a long streak.
    outer: heat >= 8 ? ["#ff3d1f", "#ff8a00"] : heat >= 5 ? ["#ff5a1a", "#ffa21a"] : ["#ff8a1f", "#ffc23d"],
    core: heat >= 10 ? "#cfe8ff" : "#fff3b0",
    speed: 1 - t * 0.35,
  };
}

/**
 * The streak of correct answers as a flame. It appears at two in a row and grows, brightens and
 * sheds more embers with every further right answer (flaring up each time); a wrong answer that
 * breaks a streak puts it out — it shrinks, greys and goes up in smoke. Purely decorative (the
 * count is also given as text).
 */
export function StreakFlame({
  streak,
  brokeFrom,
  label = true,
  className,
}: {
  streak: number;
  /** Start by putting out a flame of this streak (a wrong answer just broke it). */
  brokeFrom?: number;
  label?: boolean;
  className?: string;
}) {
  const [prev, setPrev] = useState(streak);
  const [doused, setDoused] = useState<{ n: number; seq: number } | null>(brokeFrom && brokeFrom >= 2 ? { n: brokeFrom, seq: 1 } : null);
  if (streak !== prev) {
    setPrev(streak);
    if (prev >= 2 && streak < prev) setDoused((d) => ({ n: prev, seq: (d?.seq ?? 0) + 1 }));
    else if (streak >= 2) setDoused(null);
  }
  useEffect(() => {
    if (!doused) return;
    const t = setTimeout(() => setDoused(null), 1800);
    return () => clearTimeout(t);
  }, [doused]);

  if (streak >= 2) {
    return (
      <span className={clsx("inline-flex items-center gap-1", className)} role="status" aria-label={`连对 ${streak} 题`}>
        <Flame key={streak} streak={streak} />
        {label && (
          <span key={`n-${streak}`} className="zl-streak-count tabular text-sm font-semibold">
            {streak}
          </span>
        )}
      </span>
    );
  }
  if (doused) {
    return (
      <span key={doused.seq} className={clsx("inline-flex items-center gap-1", className)} role="status" aria-label={`连对中断（之前连对 ${doused.n} 题）`}>
        <Flame streak={doused.n} out />
        {label && <span className="zl-streak-out tabular text-sm font-semibold text-ink-3 line-through">{doused.n}</span>}
      </span>
    );
  }
  return null;
}

function Flame({ streak, out = false }: { streak: number; out?: boolean }) {
  const id = useId().replace(/:/g, "");
  const look = flameLook(streak);
  const embers = useMemo(
    () =>
      Array.from({ length: look.embers }, (_, i) => ({
        x: `${((i * 37) % 11) - 5}px`,
        drift: `${((i * 53) % 15) - 7}px`,
        delay: `${(i * 173) % 900}ms`,
        dur: `${900 + ((i * 97) % 600)}ms`,
        size: `${2 + (i % 3)}px`,
      })),
    [look.embers],
  );
  return (
    <span
      className={clsx("zl-fire relative inline-block shrink-0", out ? "zl-fire-out" : "zl-fire-flare")}
      style={{ width: look.size * 0.72, height: look.size, ["--glow" as string]: `${look.glow}px`, ["--speed" as string]: look.speed } as CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 56" className="zl-fire-body absolute inset-0 size-full overflow-visible">
        <defs>
          <linearGradient id={`${id}-o`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor={look.outer[0]} />
            <stop offset="1" stopColor={look.outer[1]} />
          </linearGradient>
          <radialGradient id={`${id}-c`} cx="0.5" cy="0.75" r="0.6">
            <stop offset="0" stopColor="#fff" />
            <stop offset="0.5" stopColor={look.core} />
            <stop offset="1" stopColor="#ffd84d" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path className="zl-fire-outer" fill={`url(#${id}-o)`} d="M20 2C22 13 33 19 34 33c1 12-6 21-14 21S5 46 6 34c1-9 6-12 7-20 4 5 4 9 3 13 5-6 6-14 4-25z" />
        <path className="zl-fire-mid" fill="#ffb627" opacity="0.92" d="M20 18c2 7 9 12 9 20 0 7-4 12-9 12s-9-5-9-11c0-5 3-8 4-12 2 3 2 6 2 8 3-4 4-9 3-17z" />
        <ellipse className="zl-fire-core" cx="20" cy="42" rx="5.5" ry="8" fill={`url(#${id}-c)`} />
      </svg>
      {!out &&
        embers.map((e, i) => (
          <span
            key={i}
            className="zl-ember"
            style={{ ["--x" as string]: e.x, ["--drift" as string]: e.drift, animationDelay: e.delay, animationDuration: e.dur, width: e.size, height: e.size } as CSSProperties}
          />
        ))}
      {out &&
        [0, 1, 2].map((i) => <span key={i} className="zl-smoke" style={{ ["--d" as string]: `${i * 180}ms`, ["--x" as string]: `${(i - 1) * 5}px` } as CSSProperties} />)}
    </span>
  );
}
