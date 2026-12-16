"use client";

import { clsx } from "clsx";
import { SunMedium } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { prefersReducedMotion } from "@/lib/motion/spring";

export type TodayProgress = { day: string; count: number; goal: number };
export type GlassSplash = { kind: "in" | "out" | "fill"; n: number } | null;

const STORE = "zl:today-glass";
const readSeen = (day: string): number | null => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null") as { day: string; count: number } | null;
    return v && v.day === day ? v.count : null;
  } catch {
    return null;
  }
};
const writeSeen = (day: string, count: number) => {
  try {
    localStorage.setItem(STORE, JSON.stringify({ day, count }));
  } catch {}
};

/** Draws the glass at `from`, then (a frame later) lets a drop fall and the water rise to `to`. */
function riseFrom(el: HTMLElement, from: number, to: number, onDrop: () => void, onRisen: () => void) {
  el.style.setProperty("--level", String(from));
  el.dataset.rising = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let risen: ReturnType<typeof setTimeout> | undefined;
  const raf = requestAnimationFrame(() => {
    onDrop();
    timer = setTimeout(() => {
      delete el.dataset.rising;
      el.style.setProperty("--level", String(to));
      risen = setTimeout(onRisen, 900);
    }, 380);
  });
  return () => {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    clearTimeout(risen);
    delete el.dataset.rising;
    el.style.setProperty("--level", String(to));
  };
}

/** The water rocks from side to side and settles. */
export function slosh(el: HTMLElement, strength: number) {
  const water = el.querySelector<HTMLElement>(".zl-liquid");
  water?.animate(
    [{ rotate: "0deg" }, { rotate: `${-9 * strength}deg` }, { rotate: `${6 * strength}deg` }, { rotate: `${-3 * strength}deg` }, { rotate: "0deg" }],
    { duration: 900, easing: "ease-out" },
  );
}

/** A short buzz where the device has one (Android; iOS ignores it). */
export function buzz(pattern: number | number[]) {
  try {
    if (!prefersReducedMotion()) navigator.vibrate?.(pattern);
  } catch {}
}

/** How full the glass is for a count: a film of dew at nothing, the brim at the day's goal. */
export const levelOf = (count: number, goal: number) => (count <= 0 ? 0.06 : Math.max(0.16, Math.min(1, count / Math.max(1, goal))));

/**
 * The glass itself, as drawn anywhere (the tab bar, the shop's preview): water at `level`, its
 * skin's colours, bubbles and glints when full. `size` overrides the lens size (CSS length).
 */
export function GlassFace({
  level,
  full,
  bloom,
  skin = "",
  size,
  active,
  splash,
  drop = 0,
  spill = 0,
  lens,
  className,
}: {
  level: number;
  full: boolean;
  bloom: boolean;
  skin?: string;
  size?: string;
  active?: boolean;
  splash?: GlassSplash;
  drop?: number;
  spill?: number;
  lens?: RefObject<HTMLSpanElement | null>;
  className?: string;
}) {
  const waveId = useId().replace(/:/g, "");
  const style: CSSProperties & Record<string, string | number> = { "--level": level };
  if (size) style["--lens"] = size;
  return (
    <span
      ref={lens}
      className={clsx("zl-glass relative flex items-center justify-center rounded-full", className)}
      data-skin={skin || undefined}
      data-active={active || undefined}
      data-full={full || undefined}
      data-bloom={bloom || undefined}
      style={style}
    >
      <span className="zl-glass-inner absolute inset-0 overflow-hidden rounded-full">
        <span className="zl-liquid absolute inset-0">
          <svg className="zl-wave zl-wave-back" viewBox="0 0 112 10" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 5 Q 14 0 28 5 T 56 5 T 84 5 T 112 5 V 10 H 0 Z" fill={`url(#back-${waveId})`} />
            <defs>
              <linearGradient id={`back-${waveId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--glass-back)" />
                <stop offset="1" stopColor="var(--glass-top)" />
              </linearGradient>
            </defs>
          </svg>
          <svg className="zl-wave zl-wave-front" viewBox="0 0 112 10" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 6 Q 14 1 28 6 T 56 6 T 84 6 T 112 6 V 10 H 0 Z" fill="var(--glass-top)" />
          </svg>
          <span className="zl-liquid-body absolute inset-x-0 bottom-0">
            {/* 星河: stars in the water. */}
            {skin === "galaxy" && <span className="zl-glass-stars absolute inset-0" aria-hidden="true" />}
          </span>
          {(full || skin === "sea") && (
            <span className="zl-bubbles" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
          {/* 茶汤: a tea flower floats up once the cup is full. */}
          {skin === "tea" && full && <span className="zl-glass-float" aria-hidden="true" />}
        </span>
        <SunMedium className="zl-glass-sun zl-glass-sun-dry absolute inset-0 m-auto size-[43%]" aria-hidden="true" />
        <SunMedium className="zl-glass-sun zl-glass-sun-wet absolute inset-0 m-auto size-[43%]" aria-hidden="true" />
        {splash && <span key={`r-${splash.n}`} className="zl-ripple" aria-hidden="true" />}
        {drop > 0 && <span key={`d-${drop}`} className="zl-drop" aria-hidden="true" />}
        {drop > 0 && <span key={`dr-${drop}`} className="zl-ripple" aria-hidden="true" />}
      </span>
      {bloom && <span className="zl-glass-sparkle" aria-hidden="true" />}
      {/* Brimming over: drops run down the outside and a ring of light opens. */}
      {spill > 0 && (
        <span key={`s-${spill}`} className="zl-spill" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <b />
        </span>
      )}
    </span>
  );
}

/**
 * 今日 as a glass of time: the day's study is the water in it, rising toward the brim (the
 * daily goal). Each time something is learned a drop falls in and the level rises; the moment it
 * reaches the brim it brims over (and the phone gives a short buzz); a full glass bubbles, and at
 * twice the goal it sparkles.
 */
export function TodayGlass({ progress, active, splash, lens, skin }: { progress: TodayProgress; active: boolean; splash: GlassSplash; lens: RefObject<HTMLSpanElement | null>; skin?: string }) {
  const { day, count, goal } = progress;
  const target = levelOf(count, goal);
  const [drop, setDrop] = useState(0);
  const [spill, setSpill] = useState(0);

  // Rise from the level this device last saw today (or from the bottom on a new day): the glass
  // is drawn at that level first, then a drop falls in and the water rises to today's.
  useLayoutEffect(() => {
    const seen = readSeen(day);
    writeSeen(day, count);
    const from = seen ?? 0;
    if (from >= count || prefersReducedMotion() || !lens.current) return;
    const brims = from < goal && count >= goal;
    return riseFrom(
      lens.current,
      levelOf(from, goal),
      target,
      () => setDrop((n) => n + 1),
      () => {
        if (!brims) return;
        setSpill((n) => n + 1);
        buzz([14, 70, 24]);
      },
    );
  }, [day, count, goal, target, lens]);

  // A splash (the pill falling in, or a drop leaping out) sloshes the water.
  useEffect(() => {
    if (!splash || !lens.current || prefersReducedMotion()) return;
    slosh(lens.current, splash.kind === "in" ? 1 : 0.6);
  }, [splash, lens]);

  return <GlassFace lens={lens} level={target} full={count >= goal} bloom={count >= goal * 2} skin={skin} active={active} splash={splash} drop={drop} spill={spill} />;
}

/**
 * The sidebar's 今日: the same glass in small, water at today's level. It rises when the count
 * changes while the page is open.
 */
export function MiniGlass({ progress, skin, active }: { progress: TodayProgress; skin?: string; active?: boolean }) {
  const level = levelOf(progress.count, progress.goal);
  const full = progress.count >= progress.goal;
  const el = useRef<HTMLSpanElement>(null);
  const prev = useRef(progress.count);
  useEffect(() => {
    if (progress.count > prev.current && el.current && !prefersReducedMotion()) {
      el.current.animate([{ scale: "1" }, { scale: "1.25" }, { scale: "1" }], { duration: 520, easing: "cubic-bezier(0.3, 1.6, 0.5, 1)" });
    }
    prev.current = progress.count;
  }, [progress.count]);
  return (
    <span
      ref={el}
      className="zl-mini-glass relative size-[18px] shrink-0 overflow-hidden rounded-full"
      data-skin={skin || undefined}
      data-full={full || undefined}
      data-active={active || undefined}
      style={{ ["--level" as string]: level }}
      aria-hidden="true"
    >
      <span className="zl-mini-water absolute inset-x-0 bottom-0" />
    </span>
  );
}
