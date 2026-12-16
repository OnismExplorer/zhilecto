"use client";

import { usePathname } from "next/navigation";
import { useEffect, ViewTransition, type ReactNode } from "react";

/**
 * Pointer light on interactive surfaces: one delegated listener writes the pointer position to
 * the hovered [data-spotlight] element (CSS in src/styles/motion.css draws the glow), and rows of
 * [data-glide-list] lists share one highlight that follows the pointer.
 */
export function PointerEffects() {
  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = (e.target as Element | null)?.closest?.("[data-spotlight]") as HTMLElement | null;
        if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${e.clientX - r.left}px`);
        el.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    // Lists marked [data-glide-list]: a soft highlight slides from row to row under the pointer
    // (drawn as the list's own background, see fields.css), fading in and out at the edges.
    let list: HTMLElement | null = null;
    const leave = () => {
      list?.removeAttribute("data-glide-on");
      list?.removeAttribute("data-glide-show");
      list = null;
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const l = (e.target as Element | null)?.closest?.("[data-glide-list]") as HTMLElement | null;
      if (list && list !== l) leave();
      if (!l) return;
      let row = e.target as Element | null;
      while (row && row.parentElement !== l) row = row.parentElement;
      if (!row) return;
      const lr = l.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      l.style.setProperty("--gy", `${r.top - lr.top - l.clientTop}px`);
      l.style.setProperty("--gh", `${r.height}px`);
      if (list !== l) {
        list = l;
        // Appear in place first, then travel from row to row.
        l.setAttribute("data-glide-show", "");
        requestAnimationFrame(() => list === l && l.setAttribute("data-glide-on", ""));
      }
    };
    document.addEventListener("pointerover", onOver, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerover", onOver);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);
  return null;
}

/**
 * Route content crossfades and rises into place on navigation (React <ViewTransition>). Links
 * tagged with NAV_FORWARD (a list into an item) or NAV_BACK (the way out, see lib/motion/nav)
 * slide the page sideways instead, so the direction of travel shows. A navigation that first
 * lands on a loading placeholder plays none of this (see RouteLoading and motion.css).
 */
const PAGE_MOTION = { "nav-forward": "zl-nav-forward", "nav-back": "zl-nav-back", default: "zl-page" };

export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ViewTransition key={pathname} enter={PAGE_MOTION} exit={PAGE_MOTION} default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}
