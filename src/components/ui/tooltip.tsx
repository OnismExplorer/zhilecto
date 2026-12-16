"use client";

import { clsx } from "clsx";
import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type Ref } from "react";
import { usePresence } from "@/lib/motion/presence";
import { Portal } from "./overlay";

/**
 * Tooltip: the house replacement for the native `title`. Two looks share one behaviour:
 * - `ink` (default): a short dark hint, a line or two;
 * - `paper`: a small card with a title (and an icon) for richer content: a picture, a scale,
 *   a link. It is interactive by default, so the pointer can move into it.
 *
 * Behaviour, made for hands as much as for mice:
 * - hover opens after a short intent delay (`delay`), and once one tooltip has been shown its
 *   neighbours open at once while the pointer moves along (a shared warm-up), without the bounce;
 * - leaving closes after a short grace, long enough to cross the gap into an interactive tip;
 * - keyboard focus opens it straight away (only focus-visible: not after a click);
 * - on touch screens a tap toggles it and a tap anywhere else closes it (`touch={false}` for
 *   anchors whose tap does something);
 * - Escape closes it first, before the dialog it may sit in;
 * - it flips to the other side when there is no room, stays inside the screen, and its arrow
 *   keeps pointing at the anchor.
 *
 * The anchor is the single child (its own ref and handlers are kept). A disabled button gets no
 * pointer events: wrap it in a focusable span.
 */
export type TooltipProps = {
  content: ReactNode;
  /** A heading line (paper tips). */
  title?: ReactNode;
  /** Shown before the title. */
  icon?: ReactNode;
  tone?: "ink" | "paper";
  placement?: "top" | "bottom";
  /** Hover intent before opening, ms. */
  delay?: number;
  /** The pointer may move into it (links, selectable text). Default: paper tips. */
  interactive?: boolean;
  /** A tap toggles it on touch screens. */
  touch?: boolean;
  disabled?: boolean;
  /** Link the anchor to it with aria-describedby (off when the anchor's own label already says it). */
  describes?: boolean;
  /** Classes for the bubble (width, for example). */
  className?: string;
  children: ReactElement<Record<string, unknown>>;
};

/** Until when a newly hovered tooltip opens without waiting (one was just open). */
let warmUntil = 0;
const WARM_MS = 450;
const isWarm = () => Date.now() < warmUntil;
const warmUp = () => {
  warmUntil = Date.now() + WARM_MS;
};
const GAP = 10;
const MARGIN = 8;

type AnchorProps = {
  ref?: Ref<HTMLElement>;
  "aria-describedby"?: string;
  onPointerEnter?: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLElement>) => void;
};
function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref && typeof ref === "object") (ref as { current: T | null }).current = value;
}

export function Tooltip({ content, title, icon, tone = "ink", placement = "top", delay = 320, interactive, touch = true, disabled, describes = true, className, children }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const anchor = useRef<HTMLElement | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const { mounted, state } = usePresence(open, 140);
  const canEnter = interactive ?? tone === "paper";

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = (now = false) => {
    if (disabled) return;
    clear();
    const warm = isWarm();
    if (now || warm) {
      setInstant(warm && !now);
      setOpen(true);
    } else
      timer.current = setTimeout(() => {
        setInstant(false);
        setOpen(true);
      }, delay);
  };
  const hide = (grace = 0) => {
    clear();
    const close = () => {
      setOpen((was) => {
        if (was) warmUp();
        return false;
      });
    };
    if (grace) timer.current = setTimeout(close, grace);
    else close();
  };
  useEffect(() => clear, []);

  // Placement: above (or below) the anchor's centre, flipped when there is no room, clamped to
  // the screen; the arrow follows the anchor wherever the bubble had to move.
  useLayoutEffect(() => {
    if (!mounted) return;
    const place = () => {
      const a = anchor.current;
      const t = tip.current;
      if (!a || !t) return;
      const r = a.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const fw = t.offsetWidth;
      const fh = t.offsetHeight;
      let side = placement;
      if (side === "top" && r.top - GAP - fh < MARGIN && vh - r.bottom > r.top) side = "bottom";
      else if (side === "bottom" && r.bottom + GAP + fh > vh - MARGIN && r.top > vh - r.bottom) side = "top";
      const cx = r.left + r.width / 2;
      const left = Math.max(MARGIN, Math.min(cx - fw / 2, vw - fw - MARGIN));
      const top = side === "top" ? r.top - GAP - fh : r.bottom + GAP;
      const arrow = Math.max(14, Math.min(cx - left, fw - 14));
      t.style.left = `${left}px`;
      t.style.top = `${top}px`;
      t.style.setProperty("--arrow-x", `${arrow}px`);
      t.style.transformOrigin = `${arrow}px ${side === "top" ? "100%" : "0%"}`;
      t.dataset.side = side;
    };
    place();
    const ro = new ResizeObserver(place);
    if (tip.current) ro.observe(tip.current);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [mounted, placement]);

  // While open: Escape closes it (before anything else hears it); a press outside closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      hide();
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (anchor.current?.contains(target) || tip.current?.contains(target)) return;
      hide();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
    // hide is stable enough (it only touches refs and state setters).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The anchor keeps its own ref and handlers; ours run after them.
  const p = children.props as AnchorProps;
  const setAnchor = (el: HTMLElement | null) => {
    anchor.current = el;
    assignRef(p.ref, el);
  };
  const onPointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    p.onPointerEnter?.(e);
    if (e.pointerType !== "touch") show();
  };
  const onPointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    p.onPointerLeave?.(e);
    if (e.pointerType !== "touch") hide(canEnter ? 140 : 0);
  };
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    p.onPointerDown?.(e);
    if (e.pointerType !== "touch") hide();
    else if (touch) {
      if (open) hide();
      else show(true);
    }
  };
  const onFocus = (e: React.FocusEvent<HTMLElement>) => {
    p.onFocus?.(e);
    if (e.currentTarget.matches(":focus-visible")) show(true);
  };
  const onBlur = (e: React.FocusEvent<HTMLElement>) => {
    p.onBlur?.(e);
    if (!(canEnter && tip.current?.contains(e.relatedTarget as Node))) hide();
  };
  const describedBy = [p["aria-describedby"], mounted && describes ? id : null].filter(Boolean).join(" ") || undefined;
  // The callbacks below only touch refs when they run (events, the ref callback), never in render.
  // eslint-disable-next-line react-hooks/refs
  const anchorEl = cloneElement(children, { ref: setAnchor, "aria-describedby": describedBy, onPointerEnter, onPointerLeave, onPointerDown, onFocus, onBlur });

  return (
    <>
      {anchorEl}
      {mounted && (
        <Portal>
          <div
            ref={tip}
            id={id}
            role="tooltip"
            data-state={state}
            data-tone={tone}
            data-instant={instant || undefined}
            onPointerEnter={canEnter ? () => clear() : undefined}
            onPointerLeave={canEnter ? (e) => e.pointerType !== "touch" && hide(120) : undefined}
            onBlur={canEnter ? (e) => !anchor.current?.contains(e.relatedTarget as Node) && !e.currentTarget.contains(e.relatedTarget as Node) && hide() : undefined}
            className={clsx(
              "zl-tip fixed top-0 left-0 z-[90] text-xs leading-relaxed",
              tone === "ink" ? "w-max max-w-[min(18rem,calc(100vw-1rem))] rounded-lg bg-ink px-2.5 py-1.5 text-paper" : "w-max max-w-[min(18rem,calc(100vw-1rem))] rounded-2xl border border-line bg-surface p-3 text-ink-2",
              !canEnter && "pointer-events-none",
              className,
            )}
          >
            {title && (
              <div className={clsx("mb-1 flex items-center gap-1.5 text-sm font-semibold", tone === "ink" ? "text-paper" : "text-ink")}>
                {icon}
                {title}
              </div>
            )}
            {content}
            <span className="zl-tip-arrow" aria-hidden="true" />
          </div>
        </Portal>
      )}
    </>
  );
}
