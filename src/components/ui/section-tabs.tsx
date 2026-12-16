"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Links between the pages of one section (设置: 学习 / 外观与阅读 / 账号与安全), one page per
 * concern. The current page is marked; on a phone the row scrolls sideways rather than wrapping.
 */
export function SectionTabs({ label, tabs }: { label: string; tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-1 mb-8 overflow-x-auto px-1 [scrollbar-width:none]">
      <ul className="inline-flex gap-1 rounded-xl border border-line bg-paper-2/60 p-1">
        {tabs.map((t) => {
          const on = pathname === t.href;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={clsx(
                  "flex h-9 items-center rounded-lg px-3.5 text-sm whitespace-nowrap transition-[background-color,color,box-shadow] duration-200",
                  on ? "bg-surface font-medium text-ink shadow-[0_1px_2px_rgb(var(--shade)/0.08),inset_0_1px_0_var(--edge-light)]" : "text-ink-3 hover:bg-surface/60 hover:text-ink",
                )}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
