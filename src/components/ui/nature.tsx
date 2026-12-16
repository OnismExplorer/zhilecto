import { clsx } from "clsx";

/**
 * Small pieces of the outdoors used sparingly across the app ("晴岚"): a watercolour bloom that
 * soaks into a card's corner, a sprig that marks an eyebrow, and the sun or moon of the hour.
 * All are decorative (aria-hidden) and quiet enough to sit behind text.
 */

/**
 * A wash of watercolour: overlapping pigments with uneven, bleeding edges, soaked into the paper
 * (multiply). The washes are pre-rendered textures (public/textures, about 25 KB each), so the
 * page never runs an SVG filter; they are left out at night and in print. Position it with
 * className.
 */
export function WatercolorBloom({ tone = "morning", className }: { tone?: "morning" | "meadow" | "dusk"; className?: string }) {
  return <span data-tone={tone} className={clsx("zl-bloom pointer-events-none absolute", className)} aria-hidden="true" />;
}

/** A two-leaf sprig, the size of a letter: marks an eyebrow or a section. */
export function Sprig({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={clsx("zl-sprig size-3.5 shrink-0", className)} aria-hidden="true" focusable="false">
      <path d="M8 15V8.5" stroke="var(--pine)" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      <path className="zl-sprig-l" d="M8 10C6.9 6.6 4.2 5.2 1.4 5.6c.5 3 3.2 4.9 6.6 4.4z" style={{ fill: "var(--jade)" }} />
      <path className="zl-sprig-r" d="M8 8.6c.4-3.5 2.8-6 6.4-6.1.1 3.3-2.4 6-6.4 6.1z" style={{ fill: "color-mix(in oklab, var(--jade) 62%, var(--pine))" }} />
    </svg>
  );
}

/** Night falls at the same hour as the greeting turns to 晚上好 (see greeting in src/lib/time.ts). */
export const isNight = (hour: number) => hour < 5 || hour >= 18;

/** The sun by day (its rays turn into place as the page opens), the moon at night. */
export function SkyGlyph({ hour, className }: { hour: number; className?: string }) {
  const night = isNight(hour);
  return (
    <svg viewBox="0 0 20 20" className={clsx("size-4 shrink-0", !night && "zl-sun-rise", className)} aria-hidden="true" focusable="false">
      {night ? (
        <>
          <path d="M13.6 13.9A6 6 0 0 1 8.1 4.2a6.2 6.2 0 1 0 7.7 7.7 6 6 0 0 1-2.2 2z" style={{ fill: "var(--sun)", opacity: 0.85 }} />
          <circle className="zl-twinkle" cx="15.6" cy="4.4" r="0.9" style={{ fill: "var(--sun)" }} />
        </>
      ) : (
        <>
          <g style={{ stroke: "var(--sun)" }} strokeWidth="1.4" strokeLinecap="round">
            {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
              <line key={a} x1="10" y1="1.8" x2="10" y2="3.6" transform={`rotate(${a} 10 10)`} />
            ))}
          </g>
          <circle cx="10" cy="10" r="3.9" style={{ fill: "var(--sun)" }} />
        </>
      )}
    </svg>
  );
}
