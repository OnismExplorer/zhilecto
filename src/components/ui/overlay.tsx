"use client";

import { useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const subscribe = () => () => {};
/** True after hydration (portals and measurements need the DOM). */
export function useIsClient() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

export function Portal({ children }: { children: ReactNode }) {
  return useIsClient() ? createPortal(children, document.body) : null;
}

export type Placement = "bottom-start" | "bottom-end" | "bottom" | "top-start" | "top" | "right-start";

function placeFloating(a: HTMLElement | null, f: HTMLElement | null, { placement, offset, matchWidth }: { placement: Placement; offset: number; matchWidth: boolean }) {
  if (!a || !f) return;
  const r = a.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (matchWidth) f.style.minWidth = `${r.width}px`;
  const fw = f.offsetWidth;
  const fh = f.offsetHeight;
  const margin = 8;
  let top: number;
  let left: number;
  let origin: string;
  if (placement === "right-start") {
    left = r.right + offset;
    top = r.top;
    if (left + fw > vw - margin) left = r.left - offset - fw;
    origin = "left top";
  } else {
    const below = vh - r.bottom - offset - margin;
    const above = r.top - offset - margin;
    const wantTop = placement.startsWith("top");
    const useTop = wantTop ? above >= fh || above > below : below < fh && above > below;
    top = useTop ? r.top - offset - Math.min(fh, above) : r.bottom + offset;
    f.style.setProperty("--available-h", `${Math.max(160, useTop ? above : below)}px`);
    left = placement.endsWith("end") ? r.right - fw : placement === "bottom" || placement === "top" ? r.left + r.width / 2 - fw / 2 : r.left;
    origin = `${placement.endsWith("end") ? "right" : placement === "bottom" || placement === "top" ? "center" : "left"} ${useTop ? "bottom" : "top"}`;
  }
  left = Math.max(margin, Math.min(left, vw - fw - margin));
  top = Math.max(margin, Math.min(top, vh - margin - 40));
  f.style.top = `${top}px`;
  f.style.left = `${left}px`;
  f.style.transformOrigin = origin;
}

/**
 * Positions a floating element next to its anchor (fixed positioning, written straight to the
 * node's style so scrolling stays smooth): flips to the other side when there is no room,
 * stays inside the viewport and exposes the available height as --available-h.
 */
export function useAnchoredPosition(
  anchor: RefObject<HTMLElement | null>,
  floating: RefObject<HTMLElement | null>,
  open: boolean,
  { placement = "bottom-start", offset = 6, matchWidth = false }: { placement?: Placement; offset?: number; matchWidth?: boolean } = {},
) {
  useLayoutEffect(() => {
    if (!open) return;
    let raf = 0;
    const place = () => placeFloating(anchor.current, floating.current, { placement, offset, matchWidth });
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    place();
    const ro = new ResizeObserver(schedule);
    if (floating.current) ro.observe(floating.current);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [anchor, floating, open, placement, offset, matchWidth]);
}

/** Closes on Escape and on pointer down outside the given elements. */
export function useDismiss(open: boolean, onClose: () => void, refs: RefObject<HTMLElement | null>[]) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (refs.some((r) => r.current?.contains(e.target as Node))) return;
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open, onClose, refs]);
}

let locks = 0;
/** Locks page scroll while a modal is open (nested modals share one lock). */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    locks++;
    const html = document.documentElement;
    // The root keeps its scrollbar's room (scrollbar-gutter: stable), so hiding the scrollbar
    // shifts nothing; only browsers without that need the room padded back in.
    const gap = CSS.supports("scrollbar-gutter: stable") ? 0 : window.innerWidth - html.clientWidth;
    if (locks === 1) {
      html.style.overflow = "hidden";
      if (gap > 0) html.style.paddingRight = `${gap}px`;
    }
    return () => {
      locks--;
      if (locks === 0) {
        html.style.overflow = "";
        html.style.paddingRight = "";
      }
    };
  }, [active]);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside the container and restores focus to the previously focused element on close. */
export function useFocusTrap(container: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = container.current;
    const first = el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const [a, b] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        b.focus();
      } else if (!e.shiftKey && document.activeElement === b) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, [container, active]);
}

/** Small viewports get sheets instead of floating panels. */
export function useIsCompact(query = "(max-width: 639px)") {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
