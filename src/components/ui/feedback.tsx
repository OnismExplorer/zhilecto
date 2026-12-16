"use client";

import { clsx } from "clsx";
import type { ReactNode } from "react";

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("zl-skeleton rounded-xl", className)} aria-hidden="true" />;
}

/**
 * Sticky action bar for long forms and previews: always reachable at the bottom of the screen
 * (above the phone navigation), so the primary action never requires scrolling to the end.
 */
export function ActionBar({ children, summary, className }: { children: ReactNode; summary?: ReactNode; className?: string }) {
  return (
    <div data-action-bar="" className={clsx("sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 lg:bottom-4", className)}>
      <div className="zl-popover animate-reveal flex items-center justify-between gap-3 rounded-2xl bg-[color-mix(in_oklab,var(--surface)_97%,transparent)]! px-3 py-2.5 sm:px-4 sm:py-2.5">
        <div className="min-w-0 truncate text-sm text-ink-2">{summary}</div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">{children}</div>
      </div>
    </div>
  );
}

