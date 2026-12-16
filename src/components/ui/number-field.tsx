"use client";

import { clsx } from "clsx";
import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { animateSpring } from "@/lib/motion/spring";
import { controlClass } from "./control";

/**
 * Numeric input with − / + steppers (press and hold to repeat) and arrow-key stepping.
 * The value is clamped on blur; typing is free so the user can clear and retype.
 */
export function NumberField({
  id,
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  suffix,
  className,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  disabled,
}: {
  id?: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setText(String(value));
  }
  const decimals = (String(step).split(".")[1] ?? "").length;
  const clamp = (v: number) => Math.min(max, Math.max(min, Number(v.toFixed(decimals))));
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const bump = (d: number) => {
    const next = clamp((Number.isFinite(latest.current) ? latest.current : 0) + d * step);
    if (next === latest.current) {
      // At a limit: a small elastic nudge against it instead of a dead click.
      void animateSpring(input.current, [{ transform: `translateX(${d * 3}px)` }, { transform: "none" }], { spring: "bouncy", fill: "none" });
      return;
    }
    onChange(next);
    // The number rolls in from the direction it is moving (up for more, down for less).
    void animateSpring(input.current, [{ transform: `translateY(${d > 0 ? 9 : -9}px)`, opacity: 0.2, filter: "blur(1.5px)" }, { transform: "none", opacity: 1, filter: "blur(0)" }], { spring: "snappy", fill: "none" });
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const hold = (d: number) => {
    bump(d);
    let delay = 380;
    const again = () => {
      timer.current = setTimeout(() => {
        bump(d);
        delay = Math.max(50, delay * 0.75);
        again();
      }, delay);
    };
    again();
  };
  useEffect(() => stop, []);
  const btn = "zl-press flex w-9 shrink-0 items-center justify-center text-ink-3 pointer-coarse:w-11 hover:bg-wash-2 hover:text-ink active:[&>svg]:scale-75 [&>svg]:transition-transform [&>svg]:duration-300 disabled:opacity-30";
  return (
    <div className={clsx(controlClass, "flex h-11 items-stretch overflow-hidden p-0", className)}>
      <button type="button" tabIndex={-1} aria-label="减少" className={btn} disabled={disabled || value <= min} onPointerDown={() => hold(-1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onClick={(e) => e.detail === 0 && bump(-1)}>
        <Minus className="size-4" aria-hidden="true" />
      </button>
      {/* Value and unit sit together in the middle, wherever the field is used; a click anywhere
          between the steppers edits the number. */}
      <div
        className="flex min-w-0 flex-1 cursor-text items-center justify-center gap-1"
        onPointerDown={(e) => {
          if (e.target === input.current) return;
          e.preventDefault();
          input.current?.focus();
        }}
      >
        <input
          ref={input}
          id={id}
          type="text"
          inputMode={decimals ? "decimal" : "numeric"}
          role="spinbutton"
          aria-label={ariaLabel}
          aria-describedby={describedBy}
          aria-valuenow={value}
          aria-valuemin={Number.isFinite(min) ? min : undefined}
          aria-valuemax={Number.isFinite(max) ? max : undefined}
          disabled={disabled}
          value={text}
          onChange={(e) => {
            // Only what can be part of a number: digits, one leading minus (when negatives are allowed) and a decimal point.
            const pattern = decimals ? (min < 0 ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/) : min < 0 ? /^-?\d*$/ : /^\d*$/;
            if (!pattern.test(e.target.value)) return;
            setText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= min && n <= max) onChange(n);
          }}
          onBlur={() => {
            const n = Number(text);
            const v = Number.isFinite(n) && text.trim() !== "" ? clamp(n) : clamp(value);
            setText(String(v));
            if (v !== value) onChange(v);
          }}
          onKeyDown={(e) => {
            // The usual spin-button keys: arrows step, Page Up / Down step by ten, Home / End jump to the limits.
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              bump(e.key === "ArrowUp" ? 1 : -1);
            } else if (e.key === "PageUp" || e.key === "PageDown") {
              e.preventDefault();
              bump(e.key === "PageUp" ? 10 : -10);
            } else if ((e.key === "Home" && Number.isFinite(min)) || (e.key === "End" && Number.isFinite(max))) {
              e.preventDefault();
              onChange(e.key === "Home" ? min : max);
            }
          }}
          style={{ width: `${Math.max(1, text.length) + 0.5}ch` }}
          className="tabular min-w-[2ch] bg-transparent text-center text-body outline-none"
        />
        {suffix && <span className="shrink-0 text-sm text-ink-3">{suffix}</span>}
      </div>
      <button type="button" tabIndex={-1} aria-label="增加" className={btn} disabled={disabled || value >= max} onPointerDown={() => hold(1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onClick={(e) => e.detail === 0 && bump(1)}>
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
