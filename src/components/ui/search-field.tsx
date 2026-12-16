"use client";

import { clsx } from "clsx";
import { Search, X } from "lucide-react";
import { useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { controlClass } from "./control";

/**
 * A search box in the app's field style: the magnifier tilts and tints while focused, a clear
 * button pops in once there is text (Esc clears too), and an optional `trailing` slot (e.g. a
 * spinner) sits at the right edge.
 */
export function SearchField({
  value,
  onValueChange,
  className,
  inputClassName,
  trailing,
  onKeyDown,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: string;
  onValueChange: (v: string) => void;
  /** Classes of the wrapper (width, placement). */
  className?: string;
  inputClassName?: string;
  trailing?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={clsx("zl-field-wrap relative", className)}>
      <Search className="zl-field-icon pointer-events-none absolute z-10 top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
      <input
        ref={input}
        type="search"
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            e.stopPropagation();
            onValueChange("");
          }
          onKeyDown?.(e);
        }}
        className={clsx(controlClass, "h-11 pr-10 pl-10 [&::-webkit-search-cancel-button]:appearance-none", inputClassName)}
        {...rest}
      />
      <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
        {trailing}
        {value && !trailing && (
          <button
            type="button"
            aria-label="清除搜索"
            onClick={() => {
              onValueChange("");
              input.current?.focus();
            }}
            className="zl-press flex size-7 animate-pop items-center justify-center rounded-full text-ink-3 hover:bg-wash-2 hover:text-ink"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </span>
    </div>
  );
}
