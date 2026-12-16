"use client";

import { clsx } from "clsx";
import { useSyncExternalStore, type ReactNode } from "react";

/**
 * A keycap: a small rounded tile with a lit top edge and a hairline base, so a shortcut reads as a
 * key rather than as text in a box. Several keys (Ctrl + K) are separate caps side by side.
 */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={clsx(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line-strong/80 bg-gradient-to-b from-surface to-paper-2/70 px-1.5 font-sans text-3xs leading-none font-medium text-ink-3 shadow-[inset_0_1px_0_var(--edge-light),0_1px_0_var(--line-strong)]",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/** A key combination, one cap per key. */
export function Keys({ keys, className }: { keys: ReactNode[]; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-0.5", className)}>
      {keys.map((k, i) => (
        <Kbd key={i}>{k}</Kbd>
      ))}
    </span>
  );
}

const noSubscribe = () => () => {};
/** The shortcut modifier as the keyboard labels it: ⌘ on Apple devices, Ctrl elsewhere (Ctrl until hydrated). */
export function useModKey() {
  return useSyncExternalStore(
    noSubscribe,
    () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "Ctrl",
  );
}
