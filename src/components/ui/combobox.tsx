"use client";

import { clsx } from "clsx";
import { Glide } from "@/components/ui/glide";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { usePresence } from "@/lib/motion/presence";
import { controlClass } from "./control";
import { Portal, useAnchoredPosition, useDismiss } from "./overlay";

/** Text input with filtered suggestions (replaces <datalist>); free text is always allowed. */
export function SuggestInput({
  id,
  value,
  onChange,
  suggestions,
  placeholder,
  maxLength,
  className,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  placeholder?: string;
  maxLength?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    return suggestions.filter((s) => s.toLowerCase().includes(q) && s !== value).slice(0, 8);
  }, [suggestions, value]);
  const show = open && matches.length > 0;
  const { mounted, state } = usePresence(show, 140);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(show, close, useMemo(() => [input, panel], []));
  useAnchoredPosition(input, panel, mounted, { matchWidth: true });
  const pick = (s: string) => {
    onChange(s);
    setOpen(false);
  };
  return (
    <>
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={show}
        aria-controls={show ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={show ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(matches[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        className={clsx(controlClass, "h-11", className)}
      />
      {mounted && (
        <Portal>
          <div ref={panel} data-state={state} className="zl-overlay zl-popover fixed z-[80] overflow-hidden p-1.5">
            <ul id={listId} role="listbox" className="relative">
              <Glide follow={`[data-index="${active}"]`} deps={[active, matches.length]} className="rounded-lg bg-wash-2" />
              {matches.map((m, i) => (
                <li
                  key={m}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  onPointerMove={() => setActive(i)}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    pick(m);
                  }}
                  className={clsx("zl-stagger relative z-10 cursor-pointer rounded-lg px-3 py-2 text-sm transition-colors", i === active ? "text-ink" : "text-ink-2")}
                  style={{ ["--i" as string]: Math.min(i, 8) }}
                >
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </Portal>
      )}
    </>
  );
}
