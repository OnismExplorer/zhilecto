"use client";

import { clsx } from "clsx";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { glideTo, hideGlide } from "@/lib/motion/glide";
import { prefersReducedMotion } from "@/lib/motion/spring";
import { Glide } from "./glide";
import { Tooltip } from "./tooltip";

/** Checkbox with a drawn tick (and an indeterminate dash). The label is part of the hit area. */
export function Checkbox({
  checked,
  onChange,
  label,
  description,
  disabled,
  indeterminate,
  id,
  className,
  size = "md",
  "aria-label": ariaLabel,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  indeterminate?: boolean;
  id?: string;
  className?: string;
  size?: "sm" | "md";
  "aria-label"?: string;
}) {
  const auto = useId();
  const cid = id ?? auto;
  const on = checked || indeterminate;
  const box = (
    <button
      id={cid}
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? "mixed" : checked}
      aria-label={label ? undefined : ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "zl-press zl-hit relative flex shrink-0 items-center justify-center rounded-md border disabled:cursor-not-allowed disabled:opacity-45",
        size === "sm" ? "size-[18px]" : "size-5",
        on
          ? "border-[color-mix(in_oklab,var(--pine)_72%,black)] text-on-pine shadow-[0_2px_6px_-2px_color-mix(in_oklab,var(--pine)_55%,transparent)]"
          : "border-field-line bg-surface shadow-[inset_0_1px_2px_rgb(var(--shade)/0.06)] hover:border-[color-mix(in_oklab,var(--pine)_60%,var(--field-line))] hover:shadow-[0_0_0_3px_color-mix(in_oklab,var(--pine)_9%,transparent)]",
      )}
    >
      {/* The fill blooms from the centre on a bouncy spring; the tick is drawn as it arrives. */}
      <span
        aria-hidden="true"
        className="absolute -inset-px rounded-md bg-gradient-to-b from-[color-mix(in_oklab,var(--pine)_84%,white)] to-pine shadow-[inset_0_1px_0_rgb(255_255_255/0.18)]"
        style={{ transform: on ? "scale(1)" : "scale(0.2)", opacity: on ? 1 : 0, transition: `transform var(--spring-bouncy-ms) var(--spring-bouncy), opacity ${on ? 120 : 200}ms ease-out` }}
      />
      <svg viewBox="0 0 16 16" className="relative size-[78%]" aria-hidden="true">
        {indeterminate ? (
          <path d="M4 8h8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        ) : (
          <path
            d="M3.5 8.5 6.6 11.4 12.5 4.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            style={{ strokeDasharray: 1, strokeDashoffset: checked ? 0 : 1, transition: `stroke-dashoffset ${checked ? "320ms var(--ease-out-soft) 90ms" : "140ms ease-in"}` }}
          />
        )}
      </svg>
    </button>
  );
  if (!label) return <span className={className}>{box}</span>;
  return (
    <div className={clsx("flex items-center gap-3", disabled && "opacity-60", className)}>
      {box}
      <label htmlFor={cid} className="min-w-0 flex-1 cursor-pointer select-none text-sm text-ink-2">
        <span className="text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-ink-3">{description}</span>}
      </label>
    </div>
  );
}

/**
 * On/off switch. The colour sweeps along the track behind the thumb; the thumb stretches while
 * held (towards where it will go) and lands with a little bounce.
 */
export function Switch({ checked, onChange, label, description, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode; disabled?: boolean; id?: string }) {
  const auto = useId();
  const sid = id ?? auto;
  const [held, setHeld] = useState(false);
  // Thumb travel: 20px; held, it stretches by a quarter towards where it will go (scaled, not
  // resized, so it never lays out).
  return (
    <div className={clsx("flex items-center justify-between gap-4", disabled && "opacity-60")}>
      <label htmlFor={sid} className="min-w-0 cursor-pointer select-none text-sm">
        <span className="font-medium text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-ink-3">{description}</span>}
      </label>
      <button
        id={sid}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        onPointerDown={() => setHeld(true)}
        onPointerUp={() => setHeld(false)}
        onPointerLeave={() => setHeld(false)}
        onPointerCancel={() => setHeld(false)}
        className={clsx(
          "zl-hit relative h-7 w-12 shrink-0 rounded-full border bg-wash-3 shadow-[inset_0_1px_2px_rgb(var(--shade)/0.1)] transition-[border-color,box-shadow] duration-300",
          checked ? "border-[color-mix(in_oklab,var(--pine)_72%,black)] shadow-[var(--glow-pine)]" : "border-transparent",
        )}
      >
        <span
          aria-hidden="true"
          className="absolute inset-0 origin-left rounded-full bg-gradient-to-b from-[color-mix(in_oklab,var(--pine)_84%,white)] to-pine"
          style={{ transform: checked ? "scaleX(1)" : "scaleX(0.3)", opacity: checked ? 1 : 0, transition: "transform var(--spring-smooth-ms) var(--spring-smooth), opacity 240ms ease-out" }}
        />
        <span
          className="absolute top-[3px] left-[3px] h-5 w-5 rounded-full bg-white shadow-[0_1px_2px_rgb(var(--shade)/0.2),0_2px_6px_-1px_rgb(var(--shade)/0.18),0_0_0_0.5px_rgb(var(--shade)/0.08)]"
          style={{
            transform: `translateX(${checked ? 20 : 0}px) scaleX(${held ? 1.25 : 1})`,
            transformOrigin: checked ? "right" : "left",
            transition: "transform var(--spring-bouncy-ms) var(--spring-bouncy)",
          }}
        />
      </button>
    </div>
  );
}

export type ChoiceOption<T extends string> = { value: T; label: ReactNode; description?: ReactNode; disabled?: boolean };

/**
 * Single choice as selectable cards (replaces radio buttons). A frame glides from the previous
 * card to the chosen one while its tint fades across; arrow keys move the choice.
 */
export function RadioCards<T extends string>({
  value,
  onChange,
  options,
  name,
  columns = 1,
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: ChoiceOption<T>[];
  name?: string;
  columns?: 1 | 2 | 3;
  "aria-label"?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLSpanElement>(null);
  useSlidingPill(track, frame, `[data-value="${typeof CSS !== "undefined" ? CSS.escape(value) : value}"]`, [value, options.length]);
  return (
    <div
      ref={track}
      role="radiogroup"
      aria-label={ariaLabel ?? name}
      onKeyDown={(e) => arrowChoose(e, options.filter((o) => !o.disabled).map((o) => o.value), value, onChange)}
      className={clsx("zl-glide-track relative grid gap-3", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-3")}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={rovingTab(o.value, value, options)}
            disabled={o.disabled}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            className={clsx(
              "zl-press flex items-center gap-3.5 rounded-2xl border px-5 py-4 text-left [--press-shadow:500ms] [--press-tint:500ms] disabled:opacity-45",
              on
                ? "border-[color-mix(in_oklab,var(--pine)_45%,var(--line-strong))] bg-[color-mix(in_oklab,var(--pine-soft)_70%,var(--surface))]"
                : "border-line-strong bg-surface shadow-[0_1px_2px_rgb(var(--shade)/0.04)] hover:border-[color-mix(in_oklab,var(--ink)_20%,var(--line-strong))] hover:shadow-card",
            )}
          >
            <span className={clsx("flex size-5 shrink-0 items-center justify-center rounded-full border bg-surface transition-colors duration-300", on ? "border-pine" : "border-field-line")}>
              <span className="size-2.5 rounded-full bg-pine transition-transform" style={{ transform: on ? "scale(1)" : "scale(0)", transitionDuration: "var(--spring-bouncy-ms)", transitionTimingFunction: "var(--spring-bouncy)" }} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink">{o.label}</span>
              {o.description && <span className="mt-0.5 block text-xs leading-relaxed text-ink-3">{o.description}</span>}
            </span>
          </button>
        );
      })}
      {/* The selection frame: a ring that stands a few pixels off the chosen card (never on its
          border), following its corners. */}
      <span
        ref={frame}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 z-10 rounded-2xl outline-[1.5px] outline-offset-[3px] outline-pine outline-solid shadow-[0_8px_20px_-14px_color-mix(in_oklab,var(--pine)_70%,transparent)]"
        style={PILL_STYLE}
      />
    </div>
  );
}

/**
 * Moves a highlight ("pill") onto the active item of a track like a drop of liquid (see
 * src/lib/motion/glide.ts); the first placement and resizes are instant. Shared by Segmented,
 * NavTabs, RadioCards, pagination and the navigation bars.
 */
export function useSlidingPill(
  track: React.RefObject<HTMLElement | null>,
  pill: React.RefObject<HTMLElement | null>,
  activeSelector: string,
  deps: unknown[],
  /** Whether a move from one item to the other travels; otherwise the pill fades in on the new item. */
  travels?: (from: HTMLElement, to: HTMLElement) => boolean,
) {
  const placed = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const t = track.current;
    const p = pill.current;
    if (!t || !p) return;
    const el = t.querySelector<HTMLElement>(activeSelector);
    if (!el) {
      hideGlide(p);
      placed.current = null;
      return;
    }
    const from = placed.current;
    const travel = !!from && (from === el || !travels || travels(from, el));
    glideTo(p, t, el, { animate: travel });
    if (from && from !== el && !travel && !prefersReducedMotion()) p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
    placed.current = el;
    // Re-place at once when the track resizes (the observer's first call is only its start).
    let started = false;
    const ro = new ResizeObserver(() => {
      if (!started) return void (started = true);
      const now = t.querySelector<HTMLElement>(activeSelector);
      if (now) glideTo(p, t, now, { animate: false });
    });
    ro.observe(t);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, pill, activeSelector, ...deps]);
}

/** Style of the moving highlight in tracks: hidden until placed, fades in and out. */
export const PILL_STYLE = { opacity: 0, transition: "opacity 180ms ease-out" } as const;

/**
 * Roving focus, as in a native radio group: Tab enters the group once, on the chosen option (or
 * the first available one when nothing is chosen), and arrow keys move within it.
 */
function rovingTab<T>(v: T, value: T | null, options: { value: T; disabled?: boolean }[]) {
  const chosen = options.some((o) => o.value === value && !o.disabled);
  if (chosen) return v === value ? 0 : -1;
  return options.find((o) => !o.disabled)?.value === v ? 0 : -1;
}

/** Arrow keys move the choice within a radio group (and focus follows), like native radios. */
function arrowChoose<T extends string>(e: React.KeyboardEvent, values: T[], value: T, onChange: (v: T) => void) {
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!step || !values.length) return;
  e.preventDefault();
  const next = values[(values.indexOf(value) + step + values.length) % values.length];
  onChange(next);
  const group = e.currentTarget as HTMLElement;
  requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-value="${CSS.escape(next)}"]`)?.focus());
}

/**
 * Segmented control: options in a track; the selection flows to the chosen option like a drop
 * of liquid and a faint highlight follows the pointer over the others. Arrow keys move the
 * choice. `role="radiogroup"`.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
  full,
  grid,
  id,
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; hint?: ReactNode; icon?: ReactNode; disabled?: boolean }[];
  size?: "sm" | "md" | "lg";
  className?: string;
  full?: boolean;
  /** Lay the options out as a grid instead of a row (e.g. "grid-cols-3 sm:grid-cols-6"). */
  grid?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  useSlidingPill(track, pill, `[data-value="${typeof CSS !== "undefined" ? CSS.escape(value) : value}"]`, [value, options.length]);
  return (
    <div
      ref={track}
      id={id}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={(e) => arrowChoose(e, options.filter((o) => !o.disabled).map((o) => o.value), value, onChange)}
      className={clsx("zl-track zl-glide-track relative rounded-xl p-1", grid ? `grid gap-1 ${grid}` : "inline-flex flex-wrap", full && !grid && "flex w-full [&>button]:flex-1", className)}
    >
      <Glide hover className="rounded-lg bg-wash-2" />
      <span ref={pill} aria-hidden="true" className="zl-track-pill absolute top-0 left-0 rounded-lg" style={PILL_STYLE} />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={rovingTab(o.value, value, options)}
            disabled={o.disabled}
            data-value={o.value}
            data-glide
            onClick={() => onChange(o.value)}
            className={clsx(
              "zl-press relative z-10 flex flex-col items-center justify-center rounded-lg font-medium [--press-tint:300ms] disabled:opacity-40",
              size === "sm" && "h-8 px-3 text-meta pointer-coarse:h-10",
              size === "md" && clsx("h-9 text-sm whitespace-nowrap pointer-coarse:h-11", grid ? "px-1" : "px-4"),
              size === "lg" && "h-14 min-w-[88px] px-4",
              on ? "text-ink" : "text-ink-3 hover:text-ink-2",
            )}
          >
            <span className={clsx("flex items-center gap-1.5", size === "lg" && "text-body")}>
              {o.icon && <span className={clsx("flex transition-[transform,color] duration-500 [transition-timing-function:var(--spring-bouncy)] [&>svg]:size-4", on && "-rotate-6 text-pine")}>{o.icon}</span>}
              {o.label}
            </span>
            {o.hint && <span className="text-2xs font-normal text-ink-3">{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A toggle chip (aria-pressed) that fills with colour from where it was pressed, drawing its
 * check as the fill arrives; the check's room opens smoothly, so neighbours slide rather than
 * jump. Turning it off drains the colour back to the same point.
 */
export function ToggleChip({
  pressed,
  onChange,
  children,
  icon,
  tone = "pine",
  check = true,
  count,
  size = "md",
  className,
  "aria-label": ariaLabel,
  title,
}: {
  pressed: boolean;
  onChange: (pressed: boolean) => void;
  children?: ReactNode;
  /** Shown instead of the check (e.g. a star that fills). */
  icon?: ReactNode;
  tone?: "pine" | "solid" | "hard" | "again";
  /** Show a drawn check when pressed (ignored when an icon is given). */
  check?: boolean;
  count?: ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
  "aria-label"?: string;
  title?: string;
}) {
  const chip = (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={ariaLabel}
      data-tone={tone}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--px", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--py", `${e.clientY - r.top}px`);
      }}
      onClick={() => onChange(!pressed)}
      className={clsx("zl-chip zl-press relative isolate inline-flex items-center overflow-hidden rounded-full border text-sm", size === "sm" ? "h-8 px-3 pointer-coarse:h-10" : size === "lg" ? "h-10 px-4 pointer-coarse:h-11" : "h-9 px-3.5 pointer-coarse:h-11", className)}
    >
      <span className="zl-chip-fill" aria-hidden="true" />
      {icon ? (
        <span className="zl-chip-icon mr-1.5 flex [&>svg]:size-4">{icon}</span>
      ) : (
        check && (
          <span className="zl-chip-check" aria-hidden="true">
            <svg viewBox="0 0 16 16" className="size-3.5">
              <path d="M3.5 8.5 6.6 11.4 12.5 4.8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
            </svg>
          </span>
        )
      )}
      {children}
      {count !== undefined && <span className="tabular ml-1.5 text-xs opacity-70">{count}</span>}
    </button>
  );
  // A hint (why it is dimmed, what it does) shows as a tooltip; a tap toggles the chip instead.
  return title ? (
    <Tooltip content={title} touch={false}>
      {chip}
    </Tooltip>
  ) : (
    chip
  );
}

/**
 * Single choice as a row of chips (e.g. 10 / 20 / 30 道). The selection flows from chip to chip
 * like a drop of liquid, across rows too; the chips are outlines over it, so it shows through
 * while it travels. Arrow keys move the choice.
 */
export function ChoiceChips<T extends string | number>({
  value,
  onChange,
  options,
  className,
  "aria-label": ariaLabel,
  children,
}: {
  value: T | null;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  className?: string;
  "aria-label"?: string;
  /** Extra controls at the end of the row (e.g. a custom number). */
  children?: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const key = (v: T | null) => (v === null ? "" : String(v));
  useSlidingPill(track, pill, value === null ? "[data-none]" : `[data-chip="${typeof CSS !== "undefined" ? CSS.escape(key(value)) : key(value)}"]`, [value, options.length]);
  return (
    <div
      ref={track}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        const keys = options.map((o) => key(o.value));
        arrowChoose(e, keys, key(value), (k) => onChange(options[keys.indexOf(k)].value));
      }}
      className={clsx("zl-glide-track relative flex flex-wrap items-center gap-2", className)}
    >
      <span
        ref={pill}
        aria-hidden="true"
        className="absolute top-0 left-0 rounded-full bg-pine-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--pine)_40%,transparent),inset_0_1px_0_var(--edge-light)]"
        style={PILL_STYLE}
      />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={key(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={rovingTab(key(o.value), key(value), options.map((x) => ({ value: key(x.value) })))}
            data-chip={key(o.value)}
            data-value={key(o.value)}
            onClick={() => onChange(o.value)}
            className={clsx(
              "zl-press relative z-10 inline-flex h-9 items-center rounded-full border px-3.5 text-sm font-medium [--press-tint:300ms] pointer-coarse:h-11",
              on ? "border-transparent text-pine" : "border-line-strong text-ink-2 hover:border-[color-mix(in_oklab,var(--ink)_22%,var(--line-strong))] hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
      {children}
    </div>
  );
}
