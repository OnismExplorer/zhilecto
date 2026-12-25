"use client";

import { clsx } from "clsx";
import { Timer as TimerIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@/lib/duration";
import { Tooltip } from "@/components/ui/tooltip";

export { describeDuration, formatDuration } from "@/lib/duration";

/**
 * Counts up from `baseMs` while the page is visible (time in a hidden tab is not counted).
 * `read()` returns the current total for saving with each step.
 */
export function useStopwatch(baseMs: number, running = true) {
  const base = useRef(baseMs);
  const since = useRef<number | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!running) return;
    const start = () => {
      if (since.current === null && document.visibilityState === "visible") since.current = Date.now();
    };
    const stop = () => {
      if (since.current !== null) {
        base.current += Date.now() - since.current;
        since.current = null;
      }
    };
    start();
    const onVis = () => (document.visibilityState === "visible" ? start() : stop());
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => {
      stop();
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [running]);

  const read = () => base.current + (since.current !== null ? Date.now() - since.current : 0);
  return { read };
}

export function StopwatchDisplay({ ms, className }: { ms: number; className?: string }) {
  return (
    <Tooltip content="本次用时" describes={false}>
      <span className={clsx("tabular inline-flex items-center gap-1 text-sm text-ink-2", className)} aria-label={`已用时 ${formatDuration(ms)}`}>
        <TimerIcon className="size-4" aria-hidden="true" />
        {formatDuration(ms)}
      </span>
    </Tooltip>
  );
}

/** Whole seconds left, in ms (a second that has begun counts). */
const secondsLeft = (deadline: Date, now: number) => Math.max(0, Math.ceil((deadline.getTime() - now) / 1000) * 1000);

/**
 * Remaining time until `deadline`, on the server's clock: `serverNow` (when the page was
 * rendered) corrects for a device clock that is off. Calls `onExpire` once at zero
 * (again when the deadline has moved). `paused`: the clock stands still at `serverNow`.
 * Counts in whole seconds, as shown: whoever uses it renders once a second, and never without a deadline.
 */
export function useCountdown(deadline: Date | null, serverNow: Date, onExpire?: () => void, paused = false) {
  const offset = useRef<{ from: Date; ms: number } | null>(null);
  const fired = useRef<number | null>(null);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  });
  const atRender = deadline && secondsLeft(deadline, serverNow.getTime());
  const [remaining, setRemaining] = useState(atRender);
  useEffect(() => {
    if (paused || !deadline) return;
    // Once for each time the server told: the effect also runs again for the same one.
    if (offset.current?.from !== serverNow) offset.current = { from: serverNow, ms: serverNow.getTime() - Date.now() };
    const tick = () => {
      const t = Date.now() + offset.current!.ms;
      setRemaining(secondsLeft(deadline, t));
      if (t >= deadline.getTime() && fired.current !== deadline.getTime()) {
        fired.current = deadline.getTime();
        expire.current?.();
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [deadline, serverNow, paused]);
  return paused || !deadline ? atRender : remaining;
}

/** Countdown badge; the last minute pulses (static highlight with reduced motion). */
export function CountdownDisplay({ ms, className }: { ms: number; className?: string }) {
  const urgent = ms <= 60_000;
  const warning = ms <= 5 * 60_000;
  return (
    <span
      role="timer"
      aria-label={`剩余 ${formatDuration(ms)}`}
      className={clsx(
        "tabular inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-body font-semibold transition-colors",
        urgent ? "animate-countdown bg-again text-white" : warning ? "bg-hard-soft text-hard" : "bg-paper-2 text-ink",
        className,
      )}
    >
      <TimerIcon className="size-4" aria-hidden="true" />
      {formatDuration(ms)}
    </span>
  );
}
