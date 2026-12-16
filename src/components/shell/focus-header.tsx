import { X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/** Header for focus-mode pages: an exit link, a title and optional progress on the right. */
export function FocusHeader({ exitHref, exitLabel = "退出", title, right }: { exitHref: string; exitLabel?: string; title: ReactNode; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/90 backdrop-blur-md print:hidden">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
        <Link href={exitHref} className="-ml-2 inline-flex h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm text-ink-2 hover:bg-wash-2 hover:text-ink" aria-label={exitLabel}>
          <X className="size-5" aria-hidden="true" />
          <span className="hidden sm:inline">{exitLabel}</span>
        </Link>
        <div className="min-w-0 flex-1 truncate text-sm font-medium text-ink-2">{title}</div>
        {right}
      </div>
    </header>
  );
}
