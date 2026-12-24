"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { animateSpring } from "./spring";

/** Where a child sits in the container, at rest: transforms (a dialog growing as it opens, a glide under way) do not count. */
function placeIn(container: HTMLElement, child: HTMLElement) {
  let x = 0;
  let y = 0;
  let at: HTMLElement | null = child;
  while (at && at !== container && at !== container.offsetParent) {
    x += at.offsetLeft;
    y += at.offsetTop;
    at = at.offsetParent as HTMLElement | null;
  }
  return at === container ? { x, y } : { x: x - container.offsetLeft, y: y - container.offsetTop };
}

/**
 * FLIP layout animation: children marked `data-flip="<key>"` glide from where they were to their
 * new place whenever `order` changes (options returning to their authored order, chips closing
 * up after one is removed, wrapping onto another row). New children scale in. The first render
 * does not animate; reduced motion jumps straight to the end.
 */
export function useFlip(container: RefObject<HTMLElement | null>, order: string, { enter = false }: { enter?: boolean } = {}) {
  // Offsets from the container's corner, so scrolling between renders does not count as movement.
  const offsets = useRef<Map<string, { x: number; y: number }> | null>(null);
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const next = new Map<string, { x: number; y: number }>();
    let moved = 0;
    for (const child of el.querySelectorAll<HTMLElement>("[data-flip]")) {
      const key = child.dataset.flip!;
      const at = placeIn(el, child);
      next.set(key, at);
      if (!offsets.current) continue;
      const before = offsets.current.get(key);
      if (!before) {
        if (enter) void animateSpring(child, [{ transform: "scale(0.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { spring: "bouncy", fill: "none" });
        continue;
      }
      const dx = before.x - at.x;
      const dy = before.y - at.y;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        void animateSpring(child, [{ transform: `translate(${dx}px, ${dy}px)`, zIndex: 1 }, { transform: "none", zIndex: 1 }], { spring: "smooth", delay: moved++ * 18, fill: "none" });
      }
    }
    offsets.current = next;
  }, [container, order, enter]);
}
