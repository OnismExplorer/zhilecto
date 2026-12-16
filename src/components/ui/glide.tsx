"use client";

import { clsx } from "clsx";
import { useEffect, useLayoutEffect, useRef } from "react";
import { glideTo, hideGlide } from "@/lib/motion/glide";

/**
 * A highlight that travels between the items of its parent (which must be positioned).
 * - `follow`: a selector for the item to sit on (e.g. the keyboard-active option); it moves
 *   whenever `deps` change and hides when nothing matches.
 * - `hover`: it follows the pointer over items marked `data-glide` and fades out when the
 *   pointer leaves (mouse and pen only; touch has no hover).
 * Items draw their text above it (`relative z-10`) and drop their own hover background.
 */
export function Glide({
  follow,
  deps = [],
  hover = false,
  elastic = false,
  className,
}: {
  follow?: string;
  deps?: unknown[];
  hover?: boolean;
  elastic?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const g = ref.current;
    const track = g?.parentElement;
    if (!follow || !g || !track) return;
    const target = track.querySelector<HTMLElement>(follow);
    if (!target) {
      hideGlide(g);
      placed.current = false;
      return;
    }
    glideTo(g, track, target, { animate: placed.current, elastic });
    placed.current = true;
    // Re-place at once when the track resizes (the observer's first call is only its start).
    let started = false;
    const ro = new ResizeObserver(() => {
      if (!started) return void (started = true);
      const t = track.querySelector<HTMLElement>(follow);
      if (t) glideTo(g, track, t, { animate: false });
    });
    ro.observe(track);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, elastic, ...deps]);

  useEffect(() => {
    const g = ref.current;
    const track = g?.parentElement;
    if (!hover || !g || !track) return;
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const item = (e.target as Element).closest<HTMLElement>("[data-glide]");
      if (!item || !track.contains(item) || item.matches(":disabled, [aria-disabled='true']")) return;
      glideTo(g, track, item, { elastic: false });
    };
    const leave = () => hideGlide(g);
    track.addEventListener("pointerover", over);
    track.addEventListener("pointerleave", leave);
    // The layout changed under the pointer: fade out rather than sit at a stale place.
    let started = false;
    const ro = new ResizeObserver(() => (started ? leave() : (started = true)));
    ro.observe(track);
    return () => {
      ro.disconnect();
      track.removeEventListener("pointerover", over);
      track.removeEventListener("pointerleave", leave);
    };
  }, [hover]);

  return <span ref={ref} aria-hidden="true" className={clsx("zl-glide pointer-events-none absolute top-0 left-0", className)} style={{ opacity: 0 }} />;
}
