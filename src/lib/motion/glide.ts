/**
 * Moving highlights ("glides"): one absolutely positioned element inside a track that travels to
 * whichever item is active, hovered or focused, instead of each item switching its own
 * background. Two kinds of travel:
 * - elastic: the selection indicator moves like a drop of liquid — its leading edge races ahead,
 *   the trailing edge follows and it settles with a slight overshoot, squashing a little on long
 *   moves (tabs, segmented controls, navigation, pagination, radio cards);
 * - smooth: the hover / keyboard highlight follows the pointer on a short spring (lists, menus).
 * Positions are measured relative to the track (offset*), so scrolling never counts as movement.
 */
import { curve, prefersReducedMotion } from "./spring";

export type Box = { x: number; y: number; w: number; h: number };

/** The item's layout box inside its offset parent (the track). */
export const boxOf = (el: HTMLElement): Box => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });

/** Where the glide is drawn right now (mid-animation included), in track coordinates. */
export function visualBox(glide: HTMLElement, track: HTMLElement): Box {
  const t = track.getBoundingClientRect();
  const g = glide.getBoundingClientRect();
  return { x: g.left - t.left - track.clientLeft + track.scrollLeft, y: g.top - t.top - track.clientTop + track.scrollTop, w: g.width, h: g.height };
}

export const frame = (b: Box): Keyframe => ({ transform: `translate(${b.x}px, ${b.y}px)`, width: `${b.w}px`, height: `${b.h}px` });

export function setBox(el: HTMLElement, b: Box) {
  el.style.transform = `translate(${b.x}px, ${b.y}px)`;
  el.style.width = `${b.w}px`;
  el.style.height = `${b.h}px`;
}

const near = (a: Box, b: Box) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;

/**
 * The in-between frame of an elastic move: along each axis the leading edge has covered most of
 * the way and the trailing edge only a little, so the indicator stretches towards its target.
 */
export function stretched(from: Box, to: Box): Box {
  const LEAD = 0.84;
  const LAG = 0.26;
  const axis = (a0: number, a1: number, b0: number, b1: number) => {
    // a: start edge (left / top), b: end edge (right / bottom).
    const forward = a1 > a0 || (a1 === a0 && b1 > b0);
    return forward ? [a0 + (a1 - a0) * LAG, b0 + (b1 - b0) * LEAD] : [a0 + (a1 - a0) * LEAD, b0 + (b1 - b0) * LAG];
  };
  const [l, r] = axis(from.x, to.x, from.x + from.w, to.x + to.w);
  const [t, b] = axis(from.y, to.y, from.y + from.h, to.y + to.h);
  // A long horizontal move squashes the drop a little (and vice versa).
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const squashY = dx > dy ? Math.min(0.08, dx / 2400) : 0;
  const squashX = dy > dx ? Math.min(0.06, dy / 2400) : 0;
  const h = (b - t) * (1 - squashY);
  const w = (r - l) * (1 - squashX);
  return { x: l + ((r - l) - w) / 2, y: t + ((b - t) - h) / 2, w, h };
}

/**
 * Moves `glide` onto `target` (both inside `track`). `animate: false` places it at once (first
 * placement, resize); otherwise it travels from wherever it is drawn now.
 */
export function glideTo(glide: HTMLElement, track: HTMLElement, target: HTMLElement, { animate = true, elastic = true }: { animate?: boolean; elastic?: boolean } = {}) {
  const to = boxOf(target);
  const running = glide.getAnimations();
  const from = animate && glide.style.opacity !== "0" ? visualBox(glide, track) : null;
  for (const a of running) a.cancel();
  setBox(glide, to);
  glide.style.opacity = "1";
  if (!from || near(from, to) || prefersReducedMotion()) return;
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  if (elastic && dist > 4) {
    // A light settle: enough overshoot to feel alive, not so much that the trailing edge (which
    // still has most of its way to go) overtakes and pinches the drop.
    const settle = curve({ stiffness: 360, damping: 27 });
    glide.animate(
      [
        { ...frame(from), easing: "cubic-bezier(0.32, 0, 0.18, 1)" },
        { ...frame(stretched(from, to)), offset: 0.38, easing: settle.easing },
        frame(to),
      ],
      { duration: Math.min(760, 520 + dist * 0.4) },
    );
  } else {
    const c = curve("snappy");
    glide.animate([frame(from), frame(to)], { duration: c.duration, easing: c.easing });
  }
}

const collapse = new WeakMap<HTMLElement, number>();

/**
 * Hides the glide (fading out); the next appearance places it without travelling. Once faded it
 * collapses to the track's corner, so a highlight left where the pointer last was cannot stick
 * out of a track that has since become narrower (it would make the page scroll sideways).
 */
export function hideGlide(glide: HTMLElement) {
  glide.style.opacity = "0";
  clearTimeout(collapse.get(glide));
  collapse.set(
    glide,
    window.setTimeout(() => {
      if (glide.style.opacity !== "0") return;
      for (const a of glide.getAnimations()) a.cancel();
      setBox(glide, { x: 0, y: 0, w: 0, h: 0 });
    }, 260),
  );
}
