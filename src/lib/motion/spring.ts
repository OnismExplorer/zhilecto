/**
 * Spring motion for the whole interface. A damped spring is simulated once and sampled into a
 * CSS `linear()` easing, so CSS transitions, keyframes and the Web Animations API all move with
 * the same physical feel (fast start, natural settle, optional overshoot) — no animation library.
 */
export type Spring = { stiffness: number; damping: number; mass?: number };

/** The house springs. snappy: controls and toggles; smooth: panels and pages; bouncy: delight. */
export const SPRINGS = {
  snappy: { stiffness: 520, damping: 40 },
  smooth: { stiffness: 320, damping: 34 },
  bouncy: { stiffness: 340, damping: 19 },
  gentle: { stiffness: 120, damping: 20 },
} satisfies Record<string, Spring>;
export type SpringName = keyof typeof SPRINGS;

export type SpringCurve = { easing: string; duration: number };

/** Simulates x'' = (-k(x-1) - c v) / m from 0 at rest and samples it into linear(). */
export function springCurve({ stiffness, damping, mass = 1 }: Spring, points = 48): SpringCurve {
  const dt = 1 / 1000;
  let x = 0;
  let v = 0;
  const xs: number[] = [];
  let t = 0;
  let still = 0;
  // Settle when position and velocity stay tiny for 30 ms (capped at 3 s).
  while (t < 3 && still < 30) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * dt;
    x += v * dt;
    xs.push(x);
    t += dt;
    still = Math.abs(x - 1) < 0.0008 && Math.abs(v) < 0.02 ? still + 1 : 0;
  }
  const duration = Math.round(xs.length);
  const samples: string[] = [];
  for (let i = 0; i <= points; i++) {
    const idx = Math.min(xs.length - 1, Math.round((i / points) * (xs.length - 1)));
    samples.push(i === points ? "1" : String(Math.round(xs[idx] * 10000) / 10000));
  }
  return { easing: `linear(0, ${samples.slice(1).join(", ")})`, duration };
}

const cache = new Map<string, SpringCurve>();
export function curve(spring: SpringName | Spring): SpringCurve {
  const key = typeof spring === "string" ? spring : JSON.stringify(spring);
  let c = cache.get(key);
  if (!c) cache.set(key, (c = springCurve(typeof spring === "string" ? SPRINGS[spring] : spring)));
  return c;
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Web Animations API with a spring. Reduced motion jumps to the end state (fades are kept short).
 * Resolves when finished; safe to call on detached elements.
 */
export function animateSpring(
  el: Element | null | undefined,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  opts: { spring?: SpringName | Spring; delay?: number; fill?: FillMode; duration?: number } = {},
): Promise<void> {
  if (!el || typeof (el as HTMLElement).animate !== "function") return Promise.resolve();
  const c = curve(opts.spring ?? "smooth");
  const reduce = prefersReducedMotion();
  const anim = (el as HTMLElement).animate(keyframes, {
    duration: reduce ? 1 : (opts.duration ?? c.duration),
    delay: reduce ? 0 : (opts.delay ?? 0),
    easing: reduce ? "linear" : c.easing,
    fill: opts.fill ?? "both",
  });
  return anim.finished.then(
    () => undefined,
    () => undefined,
  );
}
