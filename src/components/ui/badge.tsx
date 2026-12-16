import { clsx } from "clsx";
import type { ReactNode } from "react";
import { RATING_LABEL, type Rating } from "@/lib/review/scheduler";

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "pine" | "outline" | "warning"; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex h-6 max-w-full shrink-0 items-center gap-1 truncate whitespace-nowrap rounded-full border px-2.5 text-xs font-medium",
        tone === "neutral" && "border-transparent bg-wash-2 text-ink-2",
        tone === "pine" && "border-pine/15 bg-pine-soft text-pine",
        tone === "outline" && "border-line-strong bg-surface text-ink-2",
        tone === "warning" && "border-hard/15 bg-hard-soft text-hard",
        className,
      )}
    >
      {children}
    </span>
  );
}

const ratingTone: Record<Rating, string> = {
  again: "border-again/15 bg-again-soft text-again",
  hard: "border-hard/15 bg-hard-soft text-hard",
  good: "border-good/15 bg-good-soft text-good",
};

const ratingDot: Record<Rating, string> = { again: "bg-again", hard: "bg-hard", good: "bg-good" };

/** Rating label always carries text, never colour alone. */
export function RatingBadge({ rating }: { rating: Rating | null }) {
  if (!rating) return <Badge tone="outline">未练习</Badge>;
  return (
    <span className={clsx("inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium", ratingTone[rating])}>
      <span className={clsx("size-1.5 rounded-full", ratingDot[rating])} aria-hidden="true" />
      {RATING_LABEL[rating]}
    </span>
  );
}
