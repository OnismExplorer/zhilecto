"use client";

import { ArrowUp, ALargeSmall, EyeOff, Moon, Play, Search, Sun } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { useToast } from "@/components/ui/toast";
import { revealTheme } from "@/lib/motion/theme-reveal";
import { prefersReducedMotion } from "@/lib/motion/spring";
import { applyTheme, shownTheme, THEME_EVENT } from "@/lib/theme";
import { applyReading, READING_OPTIONS, shownReading, type Reading } from "@/lib/reading";
import { DOCK_EVENT, readDockOn, setDockOn } from "@/lib/dock-pref";
import { callAction } from "@/lib/result";
import { studyPulseAction, type StudyPulse } from "@/features/engagement/checkin-actions";
import { useCommandPalette } from "./command-palette";
import { TourTrigger } from "@/features/onboarding/components/tour";
import { DOCK_TOUR } from "@/features/onboarding/tours";

/**
 * A tool in the dock: a round button with its label under it (on a phone there is no hover to
 * explain an icon). `onSelect` gets where it was pressed (e.g. to start an effect from there).
 * `keepOpen` leaves the dock open afterwards (to see what it did).
 */
export type DockTool = { id: string; label: string; icon: ReactNode; onSelect: (at: { x: number; y: number }) => void; keepOpen?: boolean };

/** How far down before the dock comes out of its handle (it is for long pages, not for a nudge). */
const SHOW_AFTER = 320;
/** Scrolling down this much (px per frame) tucks the dock back into its handle. */
const RECEDE_STEP = 4;
const RETURN_AFTER_MS = 650;
/** Room between two tools on the arc, centre to centre (a thumb's width and a label). */
const SPACING = 60;
/** A drag from the core picks the tool within this distance of the finger. */
const PICK_RADIUS = 36;

type DockState = "tucked" | "shown";

/** When today's numbers were last asked for (the dock asks when it opens, at most every 20 s). */
let pulsedAt = 0;
function pulseStale() {
  if (Date.now() - pulsedAt < 20_000) return false;
  pulsedAt = Date.now();
  return true;
}

/** How far left the fan may reach from the core: it stays clear of 今日 in the middle of the bar. */
const REACH_X = 90;
/** The fan ends a little above level with the core (its last label clears the tab bar). */
const END = (Math.PI / 2) * 0.84;

/**
 * Where each tool sits round the core: on a quarter of an ellipse from straight up to nearly
 * left, no wider than REACH_X and as tall as the tools need, spaced evenly along it (by length).
 */
export function arcOffsets(n: number): { x: number; y: number }[] {
  if (n <= 0) return [];
  if (n === 1) return [{ x: -56, y: -56 }];
  const need = SPACING * (n - 1);
  const rx = Math.min(REACH_X, Math.max(78, need / END));
  // The quarter's length for a height, sampled; the height grows until the tools fit.
  const SAMPLES = 120;
  const walk = (ry: number) => {
    const pts = Array.from({ length: SAMPLES + 1 }, (_, k) => {
      const t = END * (k / SAMPLES); // 0 → up, END → nearly left
      return { x: -rx * Math.sin(t), y: -ry * Math.cos(t) };
    });
    const len = [0];
    for (let k = 1; k <= SAMPLES; k++) len.push(len[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y));
    return { pts, len };
  };
  let ry = rx;
  let w = walk(ry);
  while (w.len[SAMPLES] < need && ry < 400) w = walk((ry += 4));
  const total = w.len[SAMPLES];
  return Array.from({ length: n }, (_, i) => {
    const at = (total * i) / (n - 1);
    const k = Math.max(0, w.len.findIndex((l) => l >= at));
    return { x: Math.round(w.pts[k].x), y: Math.round(w.pts[k].y) };
  });
}

/** Light or dark, switched from where it was pressed. */
function useThemeTool(): DockTool {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    const read = () => setDark(shownTheme() === "dark");
    read();
    window.addEventListener(THEME_EVENT, read);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", read);
    return () => {
      window.removeEventListener(THEME_EVENT, read);
      mq.removeEventListener("change", read);
    };
  }, []);
  return {
    id: "theme",
    label: dark ? "浅色" : "深色",
    icon: dark ? <Sun className="size-[18px]" aria-hidden="true" /> : <Moon className="size-[18px]" aria-hidden="true" />,
    keepOpen: true,
    onSelect: (at) => revealTheme(() => applyTheme(shownTheme() === "dark" ? "light" : "dark"), at),
  };
}

const SIZES = Object.keys(READING_OPTIONS.size) as Reading["size"][];
/** Pages with long reading (a knowledge item, a question): the text size, a step at a time. */
const READING_PAGE = /^\/(knowledge|questions)\/[0-9a-f-]{36}(\/|$)/;

/**
 * The tool dock of phones and tablets, bottom right where a thumb rests (above the phone's tab bar).
 *
 * - At the top of a page it is only a handle at the edge; scrolled down, its core comes out (a
 *   ring round it shows how far down the page is). While the page is being scrolled down it
 *   tucks back into the handle, and comes out again when the scrolling stops or turns up.
 * - A tap on the core (or the handle) fans the tools out round it, up and to the left; tap one.
 *   Or press the core and slide the thumb onto a tool, and let go: one gesture.
 * - The tools follow the page: back to the top once scrolled, carry on with a practice left
 *   open, the text size on reading pages, search, light/dark, and putting the dock away (it can
 *   be brought back in 设置 → 外观与阅读).
 * - It steps aside while typing, steps above a sticky action bar, and only its buttons take touches.
 */
export function ToolDock({ tools: extra = [] }: { tools?: DockTool[] }) {
  const [enabled, setEnabled] = useState(true);
  const [state, setState] = useState<DockState>("tucked");
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hot, setHot] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [pulse, setPulse] = useState<StudyPulse | null>(null);
  const [size, setSize] = useState<Reading["size"] | null>(null);
  const ring = useRef<SVGCircleElement>(null);
  const core = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  // The click that ends a drag from the core is not a tap.
  const dragged = useRef(false);
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const openSearch = useCommandPalette();
  const theme = useThemeTool();

  useEffect(() => {
    const read = () => setEnabled(readDockOn());
    read();
    window.addEventListener(DOCK_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(DOCK_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setHot(null);
  }, []);

  // Where the page is, read once a frame while it scrolls.
  useEffect(() => {
    let last = window.scrollY;
    let raf = 0;
    let idle: ReturnType<typeof setTimeout> | null = null;
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const c = ring.current;
      if (c) c.style.strokeDashoffset = String(1 - Math.min(1, max > 0 ? y / max : 0));
      const down = y - last > RECEDE_STEP;
      const up = last - y > RECEDE_STEP;
      last = y;
      setScrolled(y >= SHOW_AFTER);
      if (down || up) close();
      if (y < SHOW_AFTER) return setState("tucked");
      if (down) {
        setState("tucked");
        if (idle) clearTimeout(idle);
        idle = setTimeout(() => setState(window.scrollY >= SHOW_AFTER ? "shown" : "tucked"), RETURN_AFTER_MS);
      } else setState("shown");
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
      if (idle) clearTimeout(idle);
    };
  }, [close]);

  // While a field has the focus (the keyboard is up), the dock steps aside.
  useEffect(() => {
    const isField = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches("input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select") || t.isContentEditable);
    const onIn = (e: FocusEvent) => isField(e.target) && setTyping(true);
    const onOut = (e: FocusEvent) => isField(e.target) && setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);

  // An open dock closes on Escape (the focus goes back to the core); a page change closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      core.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    if (open) close();
  }

  const fan = () => {
    setOpen(true);
    setSize(READING_PAGE.test(pathname) ? shownReading().size : null);
    // What today holds (a practice left open), at most every 20 seconds.
    if (pulseStale()) void callAction(() => studyPulseAction()).then((res) => res.ok && setPulse(res.data));
  };

  const toTop = () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    // The dock goes back into its handle at the top: the page's heading takes the focus.
    const h = document.querySelector<HTMLElement>("main h1");
    if (h) {
      if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
      h.focus({ preventScroll: true });
    }
  };

  const tools: DockTool[] = [
    ...(scrolled ? [{ id: "top", label: "回到顶部", icon: <ArrowUp className="size-[18px]" aria-hidden="true" />, onSelect: toTop }] : []),
    ...(pulse?.open && !pathname.startsWith("/practice")
      ? [{ id: "resume", label: `继续 ${pulse.open.done}/${pulse.open.total}`, icon: <Play className="size-[18px]" aria-hidden="true" />, onSelect: () => router.push(`/practice/${pulse.open!.id}`) }]
      : []),
    ...(size
      ? [
          {
            id: "size",
            label: `字号 ${READING_OPTIONS.size[size]}`,
            icon: <ALargeSmall className="size-[18px]" aria-hidden="true" />,
            keepOpen: true,
            onSelect: () => {
              const next = SIZES[(SIZES.indexOf(size) + 1) % SIZES.length];
              applyReading({ ...shownReading(), size: next });
              setSize(next);
            },
          },
        ]
      : []),
    ...extra,
    { id: "search", label: "搜索", icon: <Search className="size-[18px]" aria-hidden="true" />, onSelect: () => openSearch() },
    theme,
    {
      id: "hide",
      label: "收起工具坞",
      icon: <EyeOff className="size-[17px]" aria-hidden="true" />,
      onSelect: () => {
        setDockOn(false);
        toast({ title: "工具坞已收起", description: "可以在「设置 → 外观与阅读」里重新打开。", action: { label: "撤销", onClick: () => setDockOn(true) } });
      },
    },
  ];
  const offsets = arcOffsets(tools.length);

  const select = (i: number) => {
    const t = tools[i];
    const c = core.current?.getBoundingClientRect();
    const at = c ? { x: c.left + c.width / 2 + offsets[i].x, y: c.top + c.height / 2 + offsets[i].y } : { x: 0, y: 0 };
    t.onSelect(at);
    if (!t.keepOpen) close();
  };

  /** The tool under the finger, if any (by the arc's geometry, not by hit-testing). */
  const toolAt = (x: number, y: number) => {
    const c = core.current?.getBoundingClientRect();
    if (!c) return null;
    const cx = c.left + c.width / 2;
    const cy = c.top + c.height / 2;
    let best: number | null = null;
    let bestD = PICK_RADIUS;
    offsets.forEach((o, i) => {
      const d = Math.hypot(x - (cx + o.x), y - (cy + o.y));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };

  const onCoreDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onCoreMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) {
      d.moved = true;
      if (!open) fan();
    }
    if (d.moved) setHot(toolAt(e.clientX, e.clientY));
  };
  const onCoreUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || !d.moved) return;
    dragged.current = true;
    const i = toolAt(e.clientX, e.clientY);
    setHot(null);
    if (i !== null) select(i);
  };
  const onCoreClick = () => {
    // A drag ended on pointerup; only a plain tap (or Enter / Space) toggles.
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    if (open) close();
    else fan();
  };

  // Arrow keys walk the arc; Home/End jump to its ends.
  const onToolKey = (e: React.KeyboardEvent, i: number) => {
    const n = tools.length;
    const next = e.key === "ArrowLeft" || e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowRight" || e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (next === null) return;
    e.preventDefault();
    root.current?.querySelectorAll<HTMLButtonElement>("[data-dock-tool]")[next]?.focus();
  };

  if (!enabled) return null;
  const view = typing ? "hidden" : open ? "shown" : state;
  return (
    <>
      {open && <div className="zl-dock-scrim fixed inset-0 z-[24] lg:hidden" onClick={close} aria-hidden="true" />}
      <div
        ref={root}
        data-state={view}
        data-open={open || undefined}
        className="zl-dock pointer-events-none fixed z-[25] lg:hidden print:hidden"
        role="toolbar"
        aria-label="快捷工具"
        aria-hidden={view === "hidden" || undefined}
        inert={view === "hidden"}
        data-tour="tool-dock"
      >
        {/* At the edge, all that shows of a tucked dock. */}
        <button type="button" className="zl-dock-handle pointer-events-auto" onClick={() => (setState("shown"), fan())} aria-label="打开快捷工具" tabIndex={view === "tucked" ? 0 : -1}>
          <span aria-hidden="true" />
        </button>
        <ul id="zl-dock-tools" className="absolute inset-0" aria-label="工具">
          {tools.map((t, i) => (
            <li key={t.id} className="zl-dock-tool absolute top-1/2 left-1/2" style={{ ["--x" as string]: `${offsets[i].x}px`, ["--y" as string]: `${offsets[i].y}px`, ["--i" as string]: i }} data-hot={hot === i || undefined}>
              <button type="button" data-dock-tool="" tabIndex={open ? 0 : -1} onClick={() => select(i)} onKeyDown={(e) => onToolKey(e, i)} className="zl-dock-button zl-press pointer-events-auto flex size-11 items-center justify-center rounded-full text-ink-2" aria-label={t.label}>
                {t.icon}
              </button>
              <span className="zl-dock-label" aria-hidden="true">
                {t.label}
              </span>
            </li>
          ))}
        </ul>
        {/* Not on the editors (writing a question is no time to learn the dock). */}
        <TourTrigger tour={DOCK_TOUR} when={view === "shown" && !open && !/\/(new|edit)$/.test(pathname)} delay={700} />
        <button
          ref={core}
          type="button"
          onPointerDown={onCoreDown}
          onPointerMove={onCoreMove}
          onPointerUp={onCoreUp}
          onPointerCancel={() => ((drag.current = null), setHot(null))}
          onClick={onCoreClick}
          aria-expanded={open}
          aria-controls="zl-dock-tools"
          aria-label={open ? "收起快捷工具" : "快捷工具"}
          tabIndex={view === "shown" ? 0 : -1}
          className="zl-dock-button zl-dock-core pointer-events-auto relative flex size-12 touch-none items-center justify-center rounded-full text-pine"
        >
          {/* How far down the page is: a ring that fills as it goes. */}
          <svg viewBox="0 0 48 48" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
            <circle cx="24" cy="24" r="21.5" fill="none" stroke="var(--line)" strokeWidth="2" />
            <circle ref={ring} className="zl-dock-progress" cx="24" cy="24" r="21.5" fill="none" stroke="var(--jade)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
          </svg>
          {/* Three seeds on an arc, which turn into a cross when the tools are out. */}
          <span className="zl-dock-glyph" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </button>
      </div>
    </>
  );
}
