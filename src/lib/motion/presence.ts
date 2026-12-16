"use client";

import { useEffect, useState } from "react";
import { prefersReducedMotion } from "./spring";

/**
 * Keeps an element mounted while it plays its exit animation. Use `state` as `data-state`
 * (styles in src/styles/motion.css animate "open" and "closed").
 */
export function usePresence(open: boolean, exitMs = 180) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [exiting, setExiting] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setExiting(!open);
  }
  useEffect(() => {
    if (!exiting) return;
    const t = setTimeout(() => setExiting(false), prefersReducedMotion() ? 0 : exitMs);
    return () => clearTimeout(t);
  }, [exiting, exitMs]);
  return { mounted: open || exiting, state: (open ? "open" : "closed") as "open" | "closed" };
}
