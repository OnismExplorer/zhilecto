"use client";

import { useEffect, useRef, useState } from "react";
import { animateSpring, prefersReducedMotion } from "./spring";

/** Elements a horizontal swipe must leave alone: text entry, code, wide tables and anything opted out. */
const IGNORE = "input, textarea, select, [contenteditable='true'], .cm-editor, pre, table, [data-no-swipe]";
const THRESHOLD = 72;

/**
 * Horizontal swipes on touch screens: right → `onPrev`, left → `onNext`. The element follows the
 * finger (with resistance where there is nowhere to go), springs back on a short swipe and slides
 * out on a long one. Vertical scrolling, pinch and swipes that start in text fields, code or
 * horizontally scrollable areas are left to the browser. Returns the ref callback for the element.
 */
export function useSwipeNav(nav: { onPrev?: (() => void) | null; onNext?: (() => void) | null; enabled?: boolean }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const navRef = useRef(nav);
  useEffect(() => {
    navRef.current = nav;
  });

  useEffect(() => {
    if (!el) return;
    let start: { x: number; y: number; t: number } | null = null;
    let mode: "undecided" | "swipe" | "scroll" = "undecided";
    let dx = 0;

    const scrollsSideways = (node: Element | null) => {
      for (let n = node; n && n !== el; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (n.scrollWidth > n.clientWidth + 2 && (s.overflowX === "auto" || s.overflowX === "scroll")) return true;
      }
      return false;
    };
    const can = (dir: number) => (dir > 0 ? navRef.current.onPrev : navRef.current.onNext);
    const place = (x: number) => {
      el.style.transform = x ? `translate3d(${x}px,0,0)` : "";
      el.style.opacity = x ? String(Math.max(0.55, 1 - Math.abs(x) / 900)) : "";
    };

    const onStart = (e: TouchEvent) => {
      if (navRef.current.enabled === false || e.touches.length !== 1) return (start = null);
      const t = e.target as Element;
      if (t.closest(IGNORE) || scrollsSideways(t) || window.getSelection()?.toString()) return (start = null);
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() };
      mode = "undecided";
      dx = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 1) return;
      const x = e.touches[0].clientX - start.x;
      const y = e.touches[0].clientY - start.y;
      if (mode === "undecided") {
        if (Math.abs(x) < 10 && Math.abs(y) < 10) return;
        mode = Math.abs(x) > Math.abs(y) * 1.4 ? "swipe" : "scroll";
      }
      if (mode !== "swipe") return;
      e.preventDefault();
      // Rubber band where there is no previous / next question.
      dx = can(x) ? x : x / 4;
      if (!prefersReducedMotion()) place(dx);
    };
    const onEnd = async () => {
      if (!start || mode !== "swipe") return void (start = null);
      const fast = Math.abs(dx) > 30 && performance.now() - start.t < 250;
      const go = (Math.abs(dx) > THRESHOLD || fast) && can(dx);
      start = null;
      if (go) {
        const dir = Math.sign(dx);
        const from = { transform: `translate3d(${dx}px,0,0)`, opacity: el.style.opacity || "1" };
        // Hold the end state inline, so nothing flashes between the animation and the next question.
        el.style.transform = `translate3d(${dir * 140}px,0,0)`;
        el.style.opacity = "0";
        await animateSpring(el, [from, { transform: el.style.transform, opacity: 0 }], { spring: "snappy", duration: 160, fill: "none" });
        (dir > 0 ? navRef.current.onPrev : navRef.current.onNext)?.();
        requestAnimationFrame(() => place(0));
      } else if (dx) {
        const from = dx;
        place(0);
        void animateSpring(el, [{ transform: `translate3d(${from}px,0,0)` }, { transform: "translate3d(0,0,0)" }], { spring: "bouncy", fill: "none" });
      }
      dx = 0;
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
      place(0);
    };
  }, [el]);
  return setEl;
}
