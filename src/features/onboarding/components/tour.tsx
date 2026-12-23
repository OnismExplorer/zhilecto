"use client";

import { clsx } from "clsx";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Portal } from "@/components/ui/overlay";
import { useOptionalUser } from "@/components/shell/user-context";
import { prefersReducedMotion } from "@/lib/motion/spring";
import { callAction } from "@/lib/result";
import { markTourSeenAction } from "../actions";

/**
 * First-run guides: a few steps, each lighting up one thing on the page with a card beside it
 * (下一步, 上一步, 跳过; arrow keys, Escape).
 *
 * - A guide starts the first time its part of the app is used (its trigger is placed there), at
 *   most one at a time, and never again on any device once finished or skipped.
 * - Each step is shown only if its target is on screen on this device (`only` picks phones or
 *   desktops), so a phone and a desktop each get the steps that apply to them.
 * - The card goes beside the target where there is room, and on a phone spans the screen's
 *   width. It does not block: the page stays usable (exit, navigation, the very thing the step
 *   points at), and doing what a step describes moves the guide on (its target goes away).
 * - Never while typing: a guide waits until no text field has focus.
 */
export type TourStep = { target: string; title: string; body: ReactNode; only?: "mobile" | "desktop" };
export type TourDef = {
  id: string;
  steps: TourStep[];
  /** Only after this guide has been seen (on an earlier visit). */
  after?: string;
  /** Not on a visit where another guide was already shown: guides do not run back to back. */
  alone?: boolean;
  /** Its trigger sits with its target, and the target goes away by doing the step (counts as seen). */
  seenWhenGone?: boolean;
  /** Not once this guide has been seen (what it would show has been learned there). */
  skipIf?: string;
};

/** The sidebar is there (a narrow rail on tablets). */
const DESKTOP = "(min-width: 768px)";
const DONE_EVENT = "zl:tour-done";
/** The guide on screen (one at a time). */
let active: string | null = null;
/** Guides finished in this page's life (before the account's list catches up). */
const seenHere = new Set<string>();

/** After the account asked for the guides again. */
export function forgetSeenTours() {
  seenHere.clear();
}

function seen(list: string | undefined, id: string, here = true) {
  if (list === undefined) return true; // no account data here: no guides
  const ids = list.split(",");
  return ids.includes("*") || ids.includes(id) || (here && seenHere.has(id));
}

/** A text field has focus: the person is typing, so a guide waits. */
function typing() {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "range"].includes((el as HTMLInputElement).type)));
}

/** A modal dialog is open (its own Escape comes first). */
const modalOpen = () => !!document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]');

function onModalChange(notify: () => void) {
  const mo = new MutationObserver(notify);
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal", "role"] });
  return () => mo.disconnect();
}

/**
 * Whether a real modal is open right now. A guide is not modal; one the person opens (a preview,
 * a confirm) comes first, so the guide steps aside while it is open and comes back after.
 */
const useModalOpen = () => useSyncExternalStore(onModalChange, modalOpen, () => false);

/** The step's target if it is on screen here (a hidden copy for another layout does not count). */
function visibleTarget(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function applicable(tour: TourDef) {
  const desktop = matchMedia(DESKTOP).matches;
  return tour.steps.filter((s) => (!s.only || (s.only === "desktop") === desktop) && visibleTarget(s.target));
}

/**
 * Starts `tour` here once: after `delay`, when `when` holds, and (with `inView`) once that target
 * is half on screen.
 */
export function TourTrigger({ tour, when = true, delay = 900, inView }: { tour: TourDef; when?: boolean; delay?: number; inView?: string }) {
  const list = useOptionalUser()?.toursSeen;
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  // Another guide finishing may let this one start (one at a time, or `after`).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((n) => n + 1);
    window.addEventListener(DONE_EVENT, on);
    return () => window.removeEventListener(DONE_EVENT, on);
  }, []);

  useEffect(() => {
    if (!when || seen(list, tour.id) || (tour.after && !seen(list, tour.after, false)) || (tour.alone && seenHere.size > 0) || (tour.skipIf && seen(list, tour.skipIf))) return;
    let cancelled = false;
    let io: IntersectionObserver | null = null;
    let later: ReturnType<typeof setTimeout> | undefined;
    const start = (): void => {
      if (cancelled || active) return;
      if (typing() || modalOpen()) {
        later = setTimeout(start, 2000);
        return;
      }
      const s = applicable(tour);
      if (!s.length) return;
      active = tour.id;
      setSteps(s);
    };
    const t = setTimeout(() => {
      if (!inView) return start();
      const el = visibleTarget(inView);
      if (!el) return;
      io = new IntersectionObserver(
        ([e]) => {
          if (e.intersectionRatio < 0.5) return;
          io?.disconnect();
          later = setTimeout(start, 500);
        },
        { threshold: [0.5] },
      );
      io.observe(el);
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(t);
      clearTimeout(later);
      io?.disconnect();
    };
  }, [when, list, tour, delay, inView, tick]);

  // Leaving the page mid-guide: it is not seen yet, and the next one may start. A guide that goes
  // away with its target (rating unmounts the rating buttons) has had its action done: seen.
  useEffect(() => {
    if (!steps) return;
    return () => {
      if (active !== tour.id) return;
      active = null;
      if (tour.seenWhenGone) {
        seenHere.add(tour.id);
        void callAction(() => markTourSeenAction(tour.id));
      }
    };
  }, [steps, tour.id, tour.seenWhenGone]);

  const finish = () => {
    seenHere.add(tour.id);
    active = null;
    setSteps(null);
    void callAction(() => markTourSeenAction(tour.id));
    window.dispatchEvent(new Event(DONE_EVENT));
  };
  // The moment it was for has passed (e.g. the answer was revealed before the guide got to it):
  // what it would have taught has just been done, so it counts as seen.
  const passed = useEffectEvent(finish);
  useEffect(() => {
    if (when || !steps) return;
    const t = setTimeout(passed, 0);
    return () => clearTimeout(t);
  }, [when, steps]);

  if (!steps) return null;
  return <TourOverlay steps={steps} onDone={finish} />;
}

type Layout = { hole: { x: number; y: number; w: number; h: number; r: number }; vw: number; vh: number };
const PAD = 8;
const GAP = 14;
/** Width of the desktop sidebar (w-60 in app-shell). */
const SIDEBAR = 240;
const EDGE = 16;

function TourOverlay({ steps, onDone }: { steps: TourStep[]; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [cardH, setCardH] = useState(200);
  const card = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const step = steps[i];
  const last = i === steps.length - 1;
  // Hidden, not closed, while a modal is open: the step, its place and the keys come back after.
  const covered = useModalOpen();

  // Find the target, bring it into view, and follow it (while it scrolls there, and on resize).
  useLayoutEffect(() => {
    const el = visibleTarget(step.target);
    if (!el) {
      // Gone since the guide started (the page changed): on to the next step.
      const t = setTimeout(() => (last ? onDone() : setI((n) => n + 1)), 0);
      return () => clearTimeout(t);
    }
    const r0 = el.getBoundingClientRect();
    const vh = window.innerHeight;
    if (r0.top < 72 || r0.bottom > vh - 96) el.scrollIntoView({ block: r0.height > vh * 0.55 ? "start" : "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const w = r.width + PAD * 2;
      const h = r.height + PAD * 2;
      setLayout({ hole: { x: r.left - PAD, y: r.top - PAD, w, h, r: Math.min(radius + PAD, Math.min(w, h) / 2) }, vw: window.innerWidth, vh: window.innerHeight });
      if (card.current?.offsetHeight) setCardH(card.current.offsetHeight);
    };
    let raf = 0;
    const until = performance.now() + 900;
    const follow = () => {
      measure();
      if (performance.now() < until) raf = requestAnimationFrame(follow);
    };
    raf = requestAnimationFrame(follow);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    // The page stays usable: when the person does what the step points at, its target goes away
    // (answer revealed, rating given, page left) and the guide moves on.
    const gone = setInterval(() => {
      if (modalOpen()) return; // paused while the guide is set aside
      if (!el.isConnected || visibleTarget(step.target) !== el) {
        clearInterval(gone);
        if (last) onDone();
        else setI((n) => n + 1);
      }
    }, 300);
    return () => {
      clearInterval(gone);
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, last, onDone]);

  const next = () => (last ? onDone() : setI((n) => n + 1));
  const prev = () => setI((n) => Math.max(0, n - 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape closes the guide unless a dialog of the page's own is open; arrows only page through
      // the guide while it has focus (elsewhere they belong to the page: text, lists, sliders).
      if (e.key === "Escape" && !modalOpen()) {
        e.stopPropagation();
        onDone();
      } else if (!card.current?.contains(document.activeElement)) return;
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  // Where the card goes: beside something in the sidebar (so the entries under it stay in reach),
  // else below the target, or above it, else pinned to the far half of the screen.
  let place: { top: number; left: number; width: number; side: "right" | "above" | "below" | "pinned"; arrow: number } | null = null;
  if (layout) {
    const { hole, vw, vh } = layout;
    const phone = vw < 640;
    const width = phone ? vw - EDGE * 2 : Math.min(352, vw - EDGE * 2);
    const right = hole.x + hole.w + GAP;
    const beside = vw >= 768 && right <= SIDEBAR + GAP + PAD;
    const left = phone ? EDGE : beside ? right : Math.max(EDGE, Math.min(hole.x + hole.w / 2 - width / 2, vw - width - EDGE));
    const below = vh - (hole.y + hole.h) - GAP - EDGE;
    const above = hole.y - GAP - EDGE;
    const side = beside ? "right" : below >= cardH ? "below" : above >= cardH ? "above" : "pinned";
    const top = side === "right" ? Math.max(EDGE, Math.min(hole.y + hole.h / 2 - 32, vh - cardH - EDGE)) : side === "below" ? hole.y + hole.h + GAP : side === "above" ? hole.y - GAP - cardH : hole.y + hole.h / 2 > vh / 2 ? EDGE + 8 : vh - cardH - EDGE - 8;
    place = { top, left, width, side, arrow: side === "right" ? Math.max(22, Math.min(hole.y + hole.h / 2 - top, cardH - 22)) : Math.max(22, Math.min(hole.x + hole.w / 2 - left, width - 22)) };
  }

  return (
    <Portal>
      {layout && !covered && (
        <div
          data-soft=""
          className="zl-tour-spot pointer-events-none fixed z-[100]"
          style={{ left: layout.hole.x, top: layout.hole.y, width: layout.hole.w, height: layout.hole.h, borderRadius: layout.hole.r }}
          aria-hidden="true"
        />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        data-side={place?.side}
        data-moved={i > 0 || undefined}
        hidden={covered}
        className={clsx("zl-tour-card fixed z-[101] rounded-2xl border border-line bg-surface p-4 shadow-float", !place && "invisible")}
        style={place ? { top: place.top, left: place.left, width: place.width, ["--arrow-at" as string]: `${place.arrow}px` } : { top: 0, left: 0 }}
      >
        <div key={i} className="zl-tour-step">
          <p className="flex items-center gap-2 text-2xs font-medium tracking-wide text-pine">
            <span className="zl-tour-seed" aria-hidden="true" />
            新手指引
            <span className="tabular ml-auto text-ink-3">
              {i + 1} / {steps.length}
            </span>
          </p>
          <h2 id={titleId} className="mt-1.5 text-base font-semibold text-ink">
            {step.title}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">{step.body}</p>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={onDone} className="zl-press -ml-1.5 rounded-lg px-1.5 py-1 text-xs text-ink-3 hover:text-ink">
            {last ? "关闭" : "跳过"}
          </button>
          <span className="mx-auto flex gap-1.5" aria-hidden="true">
            {steps.map((s, n) => (
              <span key={n} className={clsx("h-1.5 rounded-full transition-[width,background-color] duration-300", n === i ? "w-4 bg-pine" : "w-1.5 bg-line-strong")} />
            ))}
          </span>
          {i > 0 && (
            <Button size="sm" onClick={prev} aria-label="上一步" className="w-8! px-0!">
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={next}>
            {last ? (
              <>
                <Check className="size-3.5" aria-hidden="true" />
                知道了
              </>
            ) : (
              <>
                下一步
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </>
            )}
          </Button>
        </div>
        {place && place.side !== "pinned" && <span className="zl-tour-arrow" aria-hidden="true" />}
      </div>
    </Portal>
  );
}
