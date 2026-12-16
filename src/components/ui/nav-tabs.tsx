"use client";

import { clsx } from "clsx";
import { Glide } from "./glide";
import Link from "next/link";
import { useRef } from "react";
import { PILL_STYLE, useSlidingPill } from "./choice";

export type NavTab = { href: string; label: string; short?: string; active: boolean; count?: number };

/**
 * Tabs that are links (each view has its own URL). The highlight springs between tabs; on
 * phones the tabs share the width equally and use their short labels.
 */
export function NavTabs({ tabs, className, "aria-label": ariaLabel }: { tabs: NavTab[]; className?: string; "aria-label"?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const activeIndex = tabs.findIndex((t) => t.active);
  useSlidingPill(track, pill, `[data-tab="${activeIndex}"]`, [activeIndex, tabs.length]);
  return (
    <nav
      ref={track}
      aria-label={ariaLabel}
      className={clsx("zl-track zl-glide-track relative grid rounded-xl p-1 sm:inline-flex", className)}
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      <Glide hover className="rounded-lg bg-wash-2" />
      <span ref={pill} aria-hidden="true" className="zl-track-pill absolute top-0 left-0 rounded-lg" style={PILL_STYLE} />
      {tabs.map((t, i) => (
        <Link
          key={t.href}
          href={t.href}
          data-tab={i}
          data-glide
          aria-current={t.active ? "page" : undefined}
          className={clsx(
            "relative z-10 flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium whitespace-nowrap transition-colors sm:px-4",
            t.active ? "text-ink" : "text-ink-3 hover:text-ink-2",
          )}
        >
          <span className="truncate">
            {t.short ? (
              <>
                <span className="sm:hidden">{t.short}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </>
            ) : (
              t.label
            )}
          </span>
          {t.count !== undefined && <span className="tabular text-xs text-ink-3">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
