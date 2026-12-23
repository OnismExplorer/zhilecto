"use client";

import { clsx } from "clsx";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { animateSpring } from "@/lib/motion/spring";

/**
 * Content that changes with a choice (e.g. the panel under a segmented control): the new content
 * slides in from the side the choice moved to, and the container's height glides between the
 * two instead of jumping. `order` gives the options in their on-screen order (for the direction).
 */
export function Swap({ k, order, children, className }: { k: string; order?: string[]; children: ReactNode; className?: string }) {
  const [seen, setSeen] = useState({ k, dir: 0 });
  if (seen.k !== k) {
    const d = order ? Math.sign(order.indexOf(k) - order.indexOf(seen.k)) : 1;
    setSeen({ k, dir: d || 1 });
  }
  const box = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const to = el.offsetHeight;
    const from = height.current;
    if (from && Math.abs(from - to) > 2) {
      void animateSpring(el, [{ height: `${from}px`, overflow: "clip" }, { height: `${to}px`, overflow: "clip" }], { spring: "smooth", fill: "none" });
    }
    height.current = to;
    const ro = new ResizeObserver(() => {
      if (!el.getAnimations().length) height.current = el.offsetHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [k]);
  return (
    <div ref={box} className={className}>
      <div key={k} className={clsx(seen.dir !== 0 && "zl-swap")} style={{ ["--dir" as string]: seen.dir } as CSSProperties}>
        {children}
      </div>
    </div>
  );
}

/**
 * Which way a sequence just moved (1: forward, -1: back; 0: not yet — the page's own entrance is
 * motion enough for the first item), for direction-aware entrances such as
 * the next question sliding in from the right and the previous one from the left.
 */
export function useStepDirection(index: number) {
  const [seen, setSeen] = useState({ index, dir: 0 });
  if (seen.index !== index) setSeen({ index, dir: index > seen.index ? 1 : -1 });
  return seen.index !== index ? (index > seen.index ? 1 : -1) : seen.dir;
}
