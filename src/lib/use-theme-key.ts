"use client";

import { useSyncExternalStore } from "react";

function subscribe(notify: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", notify);
  const mo = new MutationObserver(notify);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => {
    mq.removeEventListener("change", notify);
    mo.disconnect();
  };
}

/** "light" or "dark" as shown right now ("light" on the server): for drawings that take their colours from the page. */
export function useThemeKey(): "light" | "dark" {
  return useSyncExternalStore<"light" | "dark">(
    subscribe,
    () => (getComputedStyle(document.documentElement).colorScheme.includes("dark") ? "dark" : "light"),
    () => "light",
  );
}
