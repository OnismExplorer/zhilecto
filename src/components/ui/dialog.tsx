"use client";

import { clsx } from "clsx";
import { X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { animateSpring } from "@/lib/motion/spring";
import { usePresence } from "@/lib/motion/presence";
import { Portal, useFocusTrap, useIsCompact, useScrollLock } from "./overlay";
import { ScrollArea } from "./scroll-area";

type Props = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  /** false: Escape, the backdrop and dragging do not close it (e.g. while saving). */
  dismissible?: boolean;
  className?: string;
};

const WIDTH = { sm: "sm:max-w-[420px]", md: "sm:max-w-[560px]", lg: "sm:max-w-[760px]" };

/**
 * Modal dialog. On phones it is a bottom sheet that can be dragged down to dismiss; on larger
 * screens a centred panel that springs in. Focus is trapped and returned on close.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = "md", dismissible = true, className }: Props) {
  const { mounted, state } = usePresence(open, 220);
  const compact = useIsCompact();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  useScrollLock(mounted);
  useFocusTrap(panel, open);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);

  if (!mounted) return null;
  const close = () => dismissible && onClose();

  const onPointerDown = (e: React.PointerEvent) => {
    if (!compact || !dismissible || e.button !== 0) return;
    drag.current = { y: e.clientY, t: performance.now(), dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !panel.current) return;
    d.dy = Math.max(0, e.clientY - d.y);
    // Rubber-band: follows the finger, a little resistance at the start.
    panel.current.style.transform = `translateY(${d.dy < 24 ? d.dy * 0.6 : d.dy - 9.6}px)`;
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !panel.current) return;
    const velocity = d.dy / Math.max(1, performance.now() - d.t);
    if (d.dy > 110 || velocity > 0.6) {
      onClose();
      return;
    }
    const from = panel.current.style.transform;
    panel.current.style.transform = "";
    void animateSpring(panel.current, [{ transform: from || "none" }, { transform: "translateY(0)" }], { spring: "snappy", fill: "none" });
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6" onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          close();
        }}>
        <div className="zl-backdrop absolute inset-0 bg-[rgb(12_20_16/0.32)] backdrop-blur-[3px]" data-state={state} onClick={close} aria-hidden="true" />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descId : undefined}
          tabIndex={-1}
          data-state={state}
          className={clsx(
            "relative flex max-h-[88dvh] w-full flex-col overflow-hidden border border-line bg-surface text-ink shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-lg)] outline-none",
            compact ? "zl-sheet rounded-t-sheet pb-safe" : "zl-overlay rounded-card",
            WIDTH[size],
            className,
          )}
        >
          {/* A breath of mist across the top of the panel. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(50%_100%_at_92%_-30%,color-mix(in_oklab,var(--sun)_12%,transparent),transparent_70%),radial-gradient(70%_100%_at_62%_-40%,color-mix(in_oklab,var(--jade)_11%,transparent),transparent_70%)]" aria-hidden="true" />
          <div className="relative touch-none select-none" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
            {compact && <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line-strong" aria-hidden="true" />}
            <div className="flex items-start gap-3 px-6 pt-5 pb-3">
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="text-lg font-semibold tracking-tight">
                  {title}
                </h2>
                {description && (
                  <div id={descId} className="mt-1 text-sm leading-relaxed text-ink-2">
                    {description}
                  </div>
                )}
              </div>
              {dismissible && (
                <button type="button" onClick={onClose} aria-label="关闭" className="zl-press zl-hit -mt-1 -mr-2 flex size-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-wash-2 hover:text-ink">
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {children && <ScrollArea className="relative min-h-0 flex-1 overscroll-contain px-6 pb-4">{children}</ScrollArea>}
          {footer && <div className="relative flex flex-col-reverse gap-2 border-t border-line bg-surface-2 px-6 py-4 sm:flex-row sm:justify-end">{footer}</div>}
        </div>
      </div>
    </Portal>
  );
}
