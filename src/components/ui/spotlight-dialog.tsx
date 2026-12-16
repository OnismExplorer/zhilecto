"use client";

import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { animateSpring, prefersReducedMotion } from "@/lib/motion/spring";
import { usePresence } from "@/lib/motion/presence";
import { Portal, useFocusTrap, useScrollLock } from "./overlay";
import { ScrollArea } from "./scroll-area";

/**
 * A dialog that grows out of what was clicked. The panel morphs from the origin's rectangle into
 * place on a spring (and back into it on close), a wash of the accent colour ripples out from the
 * same point behind a blurred backdrop, and an aurora in the accent colour drifts across the
 * header. Content can stagger in with `animate-reveal` and `--i`. Without an origin it rises from
 * the centre; with reduced motion it simply appears.
 */
export function SpotlightDialog({
  open,
  onClose,
  origin,
  accent = "var(--pine)",
  eyebrow,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  /** The element the dialog grows from (its rectangle at the time of opening). */
  origin: DOMRect | null;
  /** CSS colour of the ripple and aurora. */
  accent?: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const { mounted, state } = usePresence(open, 320);
  const panel = useRef<HTMLDivElement>(null);
  const wash = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useScrollLock(mounted);
  useFocusTrap(panel, open);

  // From the origin's rectangle to the panel's, and back on close.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || !mounted || prefersReducedMotion()) return;
    const box = el.getBoundingClientRect();
    const from = origin
      ? `translate(${origin.left + origin.width / 2 - (box.left + box.width / 2)}px, ${origin.top + origin.height / 2 - (box.top + box.height / 2)}px) scale(${Math.max(0.08, origin.width / box.width)}, ${Math.max(0.04, origin.height / box.height)})`
      : "translateY(24px) scale(0.96)";
    const point = origin ? `${origin.left + origin.width / 2}px ${origin.top + origin.height / 2}px` : "50% 50%";
    if (state === "open") {
      void animateSpring(el, [{ transform: from, opacity: 0.3, borderRadius: "16px" }, { transform: "none", opacity: 1, borderRadius: "28px" }], { spring: "smooth", fill: "none" });
      void animateSpring(wash.current, [{ clipPath: `circle(0% at ${point})`, opacity: 0.55 }, { clipPath: `circle(150% at ${point})`, opacity: 0 }], { spring: "gentle", duration: 900 });
    } else {
      void animateSpring(el, [{ transform: "none", opacity: 1 }, { transform: from, opacity: 0 }], { spring: "snappy", duration: 300 });
    }
    // origin is read at each transition only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, mounted]);

  if (!mounted) return null;
  return (
    <Portal>
      <div
        className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6"
        style={{ ["--accent" as string]: accent } as CSSProperties}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onClose();
        }}
      >
        <div className="zl-backdrop absolute inset-0 bg-[rgb(12_20_16/0.32)] backdrop-blur-[3px]" data-state={state} onClick={onClose} aria-hidden="true" />
        <div ref={wash} className="pointer-events-none absolute inset-0 opacity-0" style={{ background: "radial-gradient(circle at center, var(--accent), transparent 70%)" }} aria-hidden="true" />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="relative flex max-h-[86dvh] w-full max-w-[560px] origin-center flex-col overflow-hidden rounded-card border border-line bg-surface text-ink shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-lg)] outline-none"
        >
          {/* Aurora in the accent colour behind the header. */}
          <div className="zl-aurora pointer-events-none absolute -top-24 left-1/2 h-56 w-[140%] -translate-x-1/2 opacity-40 blur-2xl" aria-hidden="true" />
          <div className="relative flex items-start gap-3 px-6 pt-6 pb-4">
            <div className="min-w-0 flex-1">
              {eyebrow && <div className="mb-1.5 text-xs font-medium tracking-wide text-ink-3">{eyebrow}</div>}
              <h2 id={titleId} className="text-lg font-semibold tracking-tight">
                {title}
              </h2>
            </div>
            <button type="button" onClick={onClose} aria-label="关闭" className="zl-press zl-hit -mt-1 -mr-2 flex size-9 shrink-0 items-center justify-center rounded-full bg-surface/70 text-ink-3 backdrop-blur hover:bg-wash-2 hover:text-ink">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {children && <ScrollArea className="relative min-h-0 flex-1 overscroll-contain px-6 pb-5">{children}</ScrollArea>}
          {footer && <div className="relative flex flex-col-reverse gap-2 border-t border-line bg-surface-2 px-6 py-4 sm:flex-row sm:justify-end">{footer}</div>}
        </div>
      </div>
    </Portal>
  );
}
