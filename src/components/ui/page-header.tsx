import type { ReactNode } from "react";
import { Sprig } from "./nature";

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      {/* Many actions go below the text instead of squeezing it into a column. */}
      <div className="min-w-0 sm:grow sm:basis-72">
        {eyebrow && (
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium tracking-[0.12em] text-ink-3">
            <Sprig />
            {eyebrow}
          </div>
        )}
        <h1 className="text-title font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-display">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-body leading-relaxed text-ink-3">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
