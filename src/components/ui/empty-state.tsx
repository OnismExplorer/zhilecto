import type { ReactNode } from "react";
import { WatercolorBloom } from "./nature";

/**
 * Nothing here yet: a small sprout growing out of a coin that holds the icon, on a quiet card with
 * a wash of watercolour soaking in above it. Calm, hopeful, and never a dead end (actions sit right below).
 */
export function EmptyState({ icon, title, children, actions }: { icon?: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="relative flex flex-col items-center overflow-hidden rounded-2xl border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
      <WatercolorBloom tone="meadow" className="-top-24 left-1/2 size-72 -translate-x-1/2" />
      {icon && (
        <div className="relative mb-5 pt-5">
          <svg viewBox="0 0 40 26" className="zl-sprout absolute -top-0.5 left-1/2 h-[26px] w-10 -translate-x-1/2" aria-hidden="true">
            <path d="M20 26V12" stroke="var(--pine)" strokeWidth="2" strokeLinecap="round" fill="none" />
            <path className="zl-leaf-l" d="M20 15c-2-6-8-9-15-8 1 6 7 10 15 8z" fill="var(--jade)" />
            <path className="zl-leaf-r" d="M20 12c1-6 6-10 13-10 0 6-5 11-13 10z" fill="color-mix(in oklab, var(--jade) 70%, var(--pine))" />
          </svg>
          <div className="relative flex size-14 items-center justify-center rounded-full border border-line bg-surface text-pine shadow-[inset_0_1px_0_var(--edge-light),0_1px_2px_rgb(var(--shade)/0.05),0_8px_20px_-12px_color-mix(in_oklab,var(--pine)_45%,transparent)]">
            {icon}
          </div>
        </div>
      )}
      <h3 className="relative text-base font-semibold text-ink">{title}</h3>
      {children && <div className="relative mt-1.5 max-w-sm text-sm leading-relaxed text-ink-3">{children}</div>}
      {actions && <div className="relative mt-6 flex flex-wrap justify-center gap-3">{actions}</div>}
    </div>
  );
}

/** In place of a chart that has nothing to draw yet: what will appear here, instead of bare axes. */
export function ChartEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-40 items-center justify-center rounded-xl border border-dashed border-line-strong bg-wash-1 px-6 py-8 text-center text-sm leading-relaxed text-ink-3">
      <p className="max-w-xs">{children}</p>
    </div>
  );
}
