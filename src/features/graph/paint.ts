import { isHexColor, isPaletteColor, labelColorsIn, type PaletteColor } from "@/lib/taxonomy";
import type { Rating } from "@/lib/review/scheduler";

/**
 * Drawing helpers for the knowledge map (pure, no React): territory colours, label collision
 * and a text-measure cache. The map reads like a landscape: each top-level topic is a watercolour
 * territory, names appear as you zoom in, and labels never sit on top of each other.
 */

/** Topics without a colour of their own get one of these in turn (no violet: it reads as default UI). */
const AUTO: PaletteColor[] = ["teal", "blue", "amber", "green", "orange", "pink", "slate", "red"];

/** The strong colour of a territory (its topic's colour, or the next of the automatic ones). */
export function territoryInk(color: string | null | undefined, index: number, dark: boolean): string {
  if (isHexColor(color)) return color;
  const name = isPaletteColor(color) ? color : AUTO[index % AUTO.length];
  return labelColorsIn(name, dark ? "dark" : "light").fg;
}

export type Mastery = { good: number; hard: number; again: number; none: number };
export const emptyMastery = (): Mastery => ({ good: 0, hard: 0, again: 0, none: 0 });
export function addRating(m: Mastery, r: Rating | null | undefined) {
  if (r === "good") m.good++;
  else if (r === "hard") m.hard++;
  else if (r === "again") m.again++;
  else m.none++;
}
export const masteryTotal = (m: Mastery) => m.good + m.hard + m.again + m.none;

/**
 * Screen-space occupancy for labels: rectangles bucketed in a coarse grid, so a few hundred labels
 * test against their neighbours only. A label that would overlap one already placed is skipped.
 */
export class LabelPlacer {
  private cells = new Map<string, number[]>();
  private rects: number[] = [];
  constructor(private cell = 72) {}

  reset() {
    this.cells.clear();
    this.rects.length = 0;
  }

  private span(x0: number, y0: number, x1: number, y1: number, fn: (key: string) => boolean | void) {
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) {
      for (let j = Math.floor(y0 / c); j <= Math.floor(y1 / c); j++) if (fn(`${i}:${j}`) === false) return false;
    }
    return true;
  }

  fits(x0: number, y0: number, x1: number, y1: number) {
    const r = this.rects;
    return this.span(x0, y0, x1, y1, (key) => {
      for (const i of this.cells.get(key) ?? []) if (x0 < r[i + 2] && x1 > r[i] && y0 < r[i + 3] && y1 > r[i + 1]) return false;
    });
  }

  add(x0: number, y0: number, x1: number, y1: number) {
    const i = this.rects.length;
    this.rects.push(x0, y0, x1, y1);
    this.span(x0, y0, x1, y1, (key) => {
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    });
  }

  /** Places the box if it is free; returns whether it was placed. */
  take(x0: number, y0: number, x1: number, y1: number) {
    if (!this.fits(x0, y0, x1, y1)) return false;
    this.add(x0, y0, x1, y1);
    return true;
  }
}

/** measureText is slow on thousands of labels per frame: widths are cached per font and text. */
export function textMeasurer(ctx: CanvasRenderingContext2D) {
  const cache = new Map<string, number>();
  return (font: string, text: string) => {
    const key = `${font}|${text}`;
    let w = cache.get(key);
    if (w === undefined) {
      if (cache.size > 6000) cache.clear();
      ctx.font = font;
      w = ctx.measureText(text).width;
      cache.set(key, w);
    }
    return w;
  };
}

/** Shortens a label to `max` characters (CJK counts as one, as it is read). */
export const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** A point on the gentle arc drawn between two nodes (quadratic curve bowed by `bend`). */
export function arcPoint(sx: number, sy: number, tx: number, ty: number, p: number, bend = 0.12) {
  const cx = (sx + tx) / 2 - (ty - sy) * bend;
  const cy = (sy + ty) / 2 + (tx - sx) * bend;
  const u = 1 - p;
  return { x: u * u * sx + 2 * u * p * cx + p * p * tx, y: u * u * sy + 2 * u * p * cy + p * p * ty };
}

export function addArc(path: Path2D, sx: number, sy: number, tx: number, ty: number, bend = 0.12) {
  path.moveTo(sx, sy);
  path.quadraticCurveTo((sx + tx) / 2 - (ty - sy) * bend, (sy + ty) / 2 + (tx - sx) * bend, tx, ty);
}
