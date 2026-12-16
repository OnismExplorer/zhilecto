"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * True once the element has scrolled into view (and stays true). Entrance animations of content
 * below the fold start when the reader gets there, not while it is off screen.
 */
export function useInView(ref: RefObject<Element | null>, { threshold = 0.35, margin = "0px 0px -8% 0px" } = {}) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      const t = setTimeout(() => setSeen(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold, rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen, threshold, margin]);
  return seen;
}
