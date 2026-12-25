"use client";

import { clsx } from "clsx";
import { BookOpen, CircleUserRound, ClipboardCheck, Library, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { PILL_STYLE } from "@/components/ui/choice";
import { boxOf, frame, glideTo, hideGlide, setBox, visualBox, type Box } from "@/lib/motion/glide";
import { prefersReducedMotion } from "@/lib/motion/spring";
import { useOptionalUser } from "./user-context";
import { buzz, TodayGlass, type GlassSplash, type TodayProgress } from "./today-glass";
import { TodayPeek } from "./today-peek";

/** Holding 今日 this long opens the peek instead of going to the page. */
const HOLD_MS = 460;

type Tab = { href: string; label: string; icon: LucideIcon; also?: string[] };

/** Phone bottom bar: 今日 in the middle, two on each side; "我的" collects everything else. */
const TODAY = "/today";
const LEFT: Tab[] = [
  { href: "/questions", label: "题库", icon: Library },
  { href: "/exams", label: "考试", icon: ClipboardCheck },
];
const RIGHT: Tab[] = [
  { href: "/knowledge", label: "知识", icon: BookOpen },
  { href: "/me", label: "我的", icon: CircleUserRound, also: ["/wrong", "/graph", "/plans", "/jobs", "/ask", "/insights", "/listen", "/interview", "/banks", "/groups", "/challenge", "/manage", "/offline", "/points", "/contributions", "/notifications", "/achievements"] },
];
const SIDE = [...LEFT, ...RIGHT];
const sideOf = (href: string) => (LEFT.some((t) => t.href === href) ? "left" : RIGHT.some((t) => t.href === href) ? "right" : null);

const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

export type { TodayProgress } from "./today-glass";

/**
 * The selection pill under the side tabs, and how it gets there:
 * - between two tabs on the same side it glides like a drop of liquid (as everywhere);
 * - across 今日 to the other side it simply appears on the new tab (no travel through the lens);
 * - leaving 今日, a drop leaps out of the lens and lands on the tab, spreading into the pill;
 * - coming to 今日, the pill gathers into a drop that falls into the lens, which splashes.
 */
/** Moves the pill for a change from `from` to `shown` (DOM only, outside React's render). */
function movePill(t: HTMLElement, p: HTMLElement, lensEl: HTMLElement | null, from: string | null, shown: string | null, splash: (kind: "in" | "out") => void) {
  const still = prefersReducedMotion() || from === null;
  // The lens's middle, in the track's coordinates (the lens stands above the track).
  const lensDrop = (w: number, h: number): Box => {
    const l = lensEl?.getBoundingClientRect();
    const r = t.getBoundingClientRect();
    const cx = l ? l.left - r.left + l.width / 2 : r.width / 2;
    const cy = l ? l.top - r.top + l.height * 0.42 : -12;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  };
  const target = shown && shown !== TODAY ? t.querySelector<HTMLElement>(`[data-tab="${shown}"]`) : null;

  if (!target) {
    if (shown === TODAY && from && from !== TODAY && !still && p.style.opacity !== "0") {
      // Into the lens: the pill gathers into a drop, arcs up and falls in.
      const at = visualBox(p, t);
      const end = lensDrop(8, 10);
      const top = Math.min(at.y, end.y) - 18;
      for (const a of p.getAnimations()) a.cancel();
      p.style.opacity = "0";
      const anim = p.animate(
        [
          { ...frame(at), opacity: 1 },
          { ...frame({ x: (at.x + end.x) / 2 + 4, y: top, w: 14, h: 14 }), opacity: 1, offset: 0.45 },
          { ...frame(end), opacity: 0.2 },
        ],
        { duration: 430, easing: "cubic-bezier(0.45, 0, 0.35, 1)" },
      );
      anim.finished.then(() => splash("in")).catch(() => {});
    } else hideGlide(p);
    return;
  }

  if (from === TODAY && !still) {
    // Out of the lens: a drop leaps out and spreads into the pill on the tab.
    const to = boxOf(target);
    const start = lensDrop(8, 10);
    for (const a of p.getAnimations()) a.cancel();
    setBox(p, to);
    p.style.opacity = "1";
    p.animate(
      [
        { ...frame(start), opacity: 0.3 },
        { ...frame({ x: (start.x + to.x + to.w / 2) / 2 - 7, y: Math.min(start.y, to.y) - 16, w: 14, h: 14 }), opacity: 1, offset: 0.42 },
        { ...frame({ x: to.x + to.w / 2 - 9, y: to.y + to.h / 2 - 7, w: 18, h: 14 }), offset: 0.72 },
        frame(to),
      ],
      { duration: 520, easing: "cubic-bezier(0.3, 0, 0.2, 1)" },
    );
    splash("out");
    return;
  }

  const sameSide = !!from && sideOf(from) !== null && sideOf(from) === sideOf(shown!);
  const wasShown = p.style.opacity !== "0";
  glideTo(p, t, target, { animate: sameSide && !still });
  // Across 今日: no travel, the pill comes up on its new tab.
  if (!sameSide && wasShown && !still) p.animate([{ opacity: 0, scale: "0.7" }, { opacity: 1, scale: "1" }], { duration: 220, easing: "ease-out" });
}

function usePill(track: RefObject<HTMLUListElement | null>, pill: RefObject<HTMLSpanElement | null>, lens: RefObject<HTMLSpanElement | null>, shown: string | null, splash: (kind: "in" | "out") => void) {
  const prev = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!track.current || !pill.current) return;
    movePill(track.current, pill.current, lens.current, prev.current, shown, splash);
    prev.current = shown;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  // Keep it on its tab when the bar changes size.
  useEffect(() => {
    const t = track.current;
    const p = pill.current;
    if (!t || !p) return;
    const ro = new ResizeObserver(() => {
      const el = prev.current && prev.current !== TODAY ? t.querySelector<HTMLElement>(`[data-tab="${prev.current}"]`) : null;
      if (el) glideTo(p, t, el, { animate: false });
    });
    ro.observe(t);
    return () => ro.disconnect();
  }, [track, pill]);
}

export function TabBar({ today }: { today: TodayProgress }) {
  const pathname = usePathname();
  const active = [{ href: TODAY } as Tab, ...SIDE].find((t) => matches(pathname, t.href) || t.also?.some((a) => matches(pathname, a)))?.href ?? null;
  // A tapped tab lights up at once, not only when its page has arrived (until the address changes).
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  if (tapped && tapped.from !== pathname) setTapped(null);
  const shown = tapped?.href ?? active;
  const tap = (href: string) => (e: MouseEvent) => {
    if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) setTapped({ href, from: pathname });
  };
  const track = useRef<HTMLUListElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const [splash, setSplash] = useState<GlassSplash>(null);
  usePill(track, pill, lens, shown, (kind) => setSplash((s) => ({ kind, n: (s?.n ?? 0) + 1 })));
  const onToday = shown === TODAY;
  const skin = useOptionalUser()?.glassSkin;

  // Held down (touch): a peek at today instead of the page. The click that follows is swallowed.
  const [peek, setPeek] = useState(false);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number; fired: boolean }>({ timer: null, x: 0, y: 0, fired: false });
  const cancelHold = () => {
    if (hold.current.timer) clearTimeout(hold.current.timer);
    hold.current.timer = null;
  };

  return (
    <nav data-tabbar="" className="pb-safe fixed inset-x-0 bottom-0 z-30 md:hidden print:hidden" aria-label="主导航">
      <div className="zl-tabbar-bg absolute inset-0 border-t border-line bg-[color-mix(in_oklab,var(--surface)_88%,transparent)] backdrop-blur-xl" aria-hidden="true" />
      <span className="zl-notch-rim pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-line" aria-hidden="true" />
      <ul ref={track} className="relative mx-auto grid max-w-md grid-cols-[1fr_1fr_5.5rem_1fr_1fr]">
        <span ref={pill} aria-hidden="true" className="absolute top-0 left-0 rounded-full bg-pine-soft" style={PILL_STYLE} />
        {LEFT.map((t) => (
          <SideTab key={t.href} tab={t} side="left" on={t.href === shown} current={t.href === active} onTap={tap(t.href)} />
        ))}
        <li className="relative">
          <Link
            href={TODAY}
            onClick={(e) => {
              if (hold.current.fired) {
                e.preventDefault();
                hold.current.fired = false;
                return;
              }
              tap(TODAY)(e);
            }}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse") return;
              hold.current = { timer: null, x: e.clientX, y: e.clientY, fired: false };
              hold.current.timer = setTimeout(() => {
                hold.current.fired = true;
                buzz(10);
                setPeek(true);
              }, HOLD_MS);
            }}
            onPointerMove={(e) => {
              if (hold.current.timer && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 10) cancelHold();
            }}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onContextMenu={(e) => e.preventDefault()}
            aria-current={active === TODAY ? "page" : undefined}
            aria-label={`今日，已学 ${today.count} / ${today.goal} 次`}
            aria-description="长按速览今天"
            className={clsx("zl-lens-link flex h-16 flex-col items-center justify-end pb-2.5 text-2xs transition-colors", onToday ? "font-semibold text-pine" : "font-medium text-ink-3", peek && "zl-lens-held")}
          >
            <span className="absolute -top-[30px] left-1/2 -translate-x-1/2 rounded-full" data-reward-target="" data-tour="today-glass">
              <span className="zl-lens-halo absolute rounded-full" aria-hidden="true" />
              <TodayGlass progress={today} active={onToday} splash={splash} lens={lens} skin={skin} />
            </span>
            <span aria-hidden="true">今日</span>
          </Link>
          {peek && <TodayPeek progress={today} skin={skin} onClose={() => setPeek(false)} />}
        </li>
        {RIGHT.map((t) => (
          <SideTab key={t.href} tab={t} side="right" on={t.href === shown} current={t.href === active} onTap={tap(t.href)} />
        ))}
      </ul>
    </nav>
  );
}

function SideTab({ tab: { href, label, icon: Icon }, side, on, current, onTap }: { tab: Tab; side: "left" | "right"; on: boolean; current: boolean; onTap: (e: MouseEvent) => void }) {
  return (
    <li>
      <Link href={href} onClick={onTap} aria-current={current ? "page" : undefined} className={clsx("flex h-16 flex-col items-center justify-center gap-1 text-2xs font-medium transition-colors", on ? "text-pine" : "text-ink-3")}>
        <span data-tab={href} data-side={side} className="relative z-10 flex h-7 w-12 items-center justify-center rounded-full">
          <Icon className={clsx("size-5 transition-transform", on && "-translate-y-px scale-110")} style={{ transitionDuration: "var(--spring-bouncy-ms)", transitionTimingFunction: "var(--spring-bouncy)" }} aria-hidden="true" />
        </span>
        {label}
      </Link>
    </li>
  );
}
