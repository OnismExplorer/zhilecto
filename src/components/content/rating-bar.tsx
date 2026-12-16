import { RATING_LABEL } from "@/lib/review/scheduler";

/** Stacked bar of self-ratings with visible counts (meaning never relies on color alone). */
export function RatingBar({ again, hard, good }: { again: number; hard: number; good: number }) {
  const total = again + hard + good;
  if (!total) return <span className="text-xs text-ink-3">近 30 天无自评</span>;
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="min-w-0">
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" aria-hidden="true">
        {again > 0 && <span className="bg-rate-1" style={{ width: pct(again) }} />}
        {hard > 0 && <span className="bg-rate-2" style={{ width: pct(hard) }} />}
        {good > 0 && <span className="bg-rate-3" style={{ width: pct(good) }} />}
      </div>
      <p className="mt-1 text-xs text-ink-3 tabular">
        {RATING_LABEL.again} {again} · {RATING_LABEL.hard} {hard} · {RATING_LABEL.good} {good}
      </p>
    </div>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className="h-full rounded-full bg-pine" style={{ width: `${pct}%` }} />
    </div>
  );
}
