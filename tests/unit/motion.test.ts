import { describe, expect, it } from "vitest";
import { stretched } from "@/lib/motion/glide";
import { springCurve } from "@/lib/motion/spring";

describe("liquid glide", () => {
  const a = { x: 0, y: 0, w: 80, h: 40 };
  const b = { x: 300, y: 0, w: 100, h: 40 };

  it("stretches towards the target: the leading edge runs ahead, the trailing edge lags", () => {
    const m = stretched(a, b);
    // Moving right: the right edge has covered most of its way, the left edge only a little.
    expect(m.x + m.w).toBeGreaterThan(a.x + a.w + 0.75 * (b.x + b.w - (a.x + a.w)));
    expect(m.x).toBeLessThan(a.x + 0.4 * (b.x - a.x));
    expect(m.w).toBeGreaterThan(Math.max(a.w, b.w));
    // A long horizontal move squashes it a little (at most 8%), centred on the track.
    expect(m.h).toBeLessThan(40);
    expect(m.h).toBeGreaterThanOrEqual(40 * 0.92);
    expect(m.y + m.h / 2).toBeCloseTo(20);
  });

  it("mirrors when moving back, and works across rows", () => {
    const m = stretched(b, a);
    expect(m.x).toBeLessThan(b.x - 0.75 * (b.x - a.x));
    expect(m.x + m.w).toBeGreaterThan(b.x + b.w - 0.4 * (b.x + b.w - (a.x + a.w)));
    const down = stretched({ x: 0, y: 0, w: 80, h: 36 }, { x: 0, y: 44, w: 80, h: 36 });
    expect(down.y + down.h).toBeGreaterThan(36 + 0.75 * 44);
    expect(down.y).toBeLessThan(0.4 * 44);
  });

  it("settles with only a light overshoot", () => {
    const c = springCurve({ stiffness: 360, damping: 27 }, 200);
    const values = c.easing.slice("linear(".length, -1).split(",").map(Number);
    expect(Math.max(...values)).toBeLessThan(1.06);
    expect(Math.max(...values)).toBeGreaterThan(1);
  });
});
