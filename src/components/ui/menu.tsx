"use client";

import { clsx } from "clsx";
import { Glide } from "@/components/ui/glide";
import { MoreHorizontal } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { usePresence } from "@/lib/motion/presence";
import { Dialog } from "./dialog";
import { Portal, useAnchoredPosition, useDismiss, useIsCompact, type Placement } from "./overlay";

export type MenuItem = { label: ReactNode; onSelect: () => void; icon?: ReactNode; tone?: "danger"; disabled?: boolean; hint?: ReactNode };

/** Overflow menu ("⋯"): a floating list on larger screens, an action sheet on phones. */
export function Menu({ items, label = "更多操作", trigger, placement = "bottom-end" }: { items: MenuItem[]; label?: string; trigger?: ReactNode; placement?: Placement }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const compact = useIsCompact();
  const id = useId();
  const { mounted, state } = usePresence(open && !compact, 150);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open && !compact, close, useMemo(() => [btn, panel], []));
  useAnchoredPosition(btn, panel, mounted, { placement });
  const run = (it: MenuItem) => {
    if (it.disabled) return;
    setOpen(false);
    it.onSelect();
  };
  const list = (sheet: boolean) => (
    <div
      role="menu"
      id={id}
      aria-label={label}
      className={sheet ? "grid gap-1 pb-2" : "relative min-w-48 p-1.5"}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
        } else if (e.key === "Enter") {
          e.preventDefault();
          run(items[active]);
        } else if (e.key === "Escape") setOpen(false);
      }}
    >
      {!sheet && <Glide follow={`[data-index="${active}"]:not(:disabled)`} deps={[active, open]} className="rounded-lg bg-wash-2" />}
      {items.map((it, i) => (
        <button
          key={i}
          type="button"
          role="menuitem"
          disabled={it.disabled}
          tabIndex={i === active ? 0 : -1}
          data-autofocus={i === 0 || undefined}
          data-index={i}
          style={{ ["--i" as string]: Math.min(i, 8) }}
          onPointerMove={() => setActive(i)}
          onClick={() => run(it)}
          className={clsx(
            "relative z-10 flex w-full items-center gap-2.5 rounded-lg px-3 text-left transition-colors disabled:opacity-40",
            sheet ? "min-h-13 text-body" : "zl-stagger min-h-9 text-sm",
            it.tone === "danger" ? "text-again" : "text-ink",
          )}
        >
          {it.icon && <span className="flex size-4 shrink-0 items-center justify-center text-ink-3 [&>svg]:size-4">{it.icon}</span>}
          <span className="flex-1">{it.label}</span>
          {it.hint && <span className="text-xs text-ink-3">{it.hint}</span>}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setActive(0);
          setOpen(!open);
        }}
        className="zl-press flex h-11 min-w-11 items-center justify-center rounded-full px-2 text-ink-2 hover:bg-wash-2 hover:text-ink"
      >
        {trigger ?? <MoreHorizontal className="size-5" aria-hidden="true" />}
      </button>
      {mounted && !compact && (
        <Portal>
          <div ref={panel} data-state={state} className="zl-overlay fixed z-[80] zl-popover">
            {list(false)}
          </div>
        </Portal>
      )}
      {compact && (
        <Dialog open={open} onClose={close} title={label} size="sm">
          {list(true)}
        </Dialog>
      )}
    </>
  );
}
