import { clsx } from "clsx";
import { ViewTransition, type ReactNode } from "react";

/**
 * The root of every route's loading.tsx. A navigation that lands here shows it at once, with no
 * page transition (see motion.css: a transition into a placeholder only delays the real page and
 * leaves the old one lying over it); when the page arrives, the placeholder dissolves into it.
 */
export function RouteLoading({ as: Tag = "div", className, children }: { as?: "div" | "main"; className?: string; children: ReactNode }) {
  return (
    <ViewTransition exit="zl-loaded" default="none">
      <Tag data-route-loading="" aria-busy="true" aria-label="正在加载" className={clsx("animate-fade", className)}>
        {children}
      </Tag>
    </ViewTransition>
  );
}

/** Loading placeholders for routes outside the app shell (server components). */

/** Focus mode and practice: the sticky header with progress, a question card and an answer area. */
export function FocusSkeleton() {
  return (
    <RouteLoading className="min-h-dvh bg-paper">
      <div className="sticky top-0 border-b border-line/70 bg-paper/90">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <div className="zl-skeleton size-8 rounded-lg" />
          <div className="zl-skeleton h-1.5 flex-1 rounded-full" />
          <div className="zl-skeleton h-4 w-10 rounded-md" />
        </div>
      </div>
      <div className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
        <div className="zl-skeleton mb-4 h-4 w-24 rounded-md" />
        <div className="space-y-2.5">
          <div className="zl-skeleton h-6 w-11/12 rounded-lg" />
          <div className="zl-skeleton h-6 w-3/5 rounded-lg" />
        </div>
        <div className="mt-8 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="zl-skeleton h-14 rounded-2xl" style={{ opacity: 1 - i * 0.2 }} />
          ))}
        </div>
      </div>
    </RouteLoading>
  );
}

/** A shared card page (/c, /s): one centred card. */
export function CardSkeleton() {
  return (
    <RouteLoading as="main" className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <div className="zl-skeleton aspect-[4/5] rounded-3xl" />
        <div className="zl-skeleton mx-auto h-11 w-40 rounded-xl" />
      </div>
    </RouteLoading>
  );
}
