import Link from "next/link";
import type { ReactNode } from "react";

/** A headline number with what it counts and, below, a line of context. */
export function StatTile({ label, value, hint, href, icon }: { label: string; value: ReactNode; hint?: ReactNode; href?: string; icon?: ReactNode }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-2 font-display text-[1.75rem] leading-none font-semibold tracking-tight tabular">{value}</div>
      {hint && <div className="mt-2 text-xs text-ink-3">{hint}</div>}
    </>
  );
  const cls = "block rounded-2xl border border-line bg-surface p-4 shadow-[inset_0_1px_0_var(--edge-light)] sm:p-5";
  return href ? (
    <Link href={href} className={`${cls} transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-card`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
