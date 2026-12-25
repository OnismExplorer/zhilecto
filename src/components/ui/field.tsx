"use client";

import { clsx } from "clsx";
import { Children, cloneElement, isValidElement, useState, type InputHTMLAttributes, type ReactElement, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";

export { controlClass } from "./control";
import { controlClass } from "./control";

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
  aside,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
  aside?: ReactNode;
}) {
  const messageId = htmlFor ? `${htmlFor}-${error ? "error" : "hint"}` : undefined;
  // The control labelled by this field (a direct child with id={htmlFor}) is tied to its message:
  // screen readers read the hint or error with it, and an error marks it invalid. Props the
  // control sets itself win.
  const control = Children.map(children, (child) => {
    if (!htmlFor || !isValidElement(child)) return child;
    const props = child.props as { id?: string; "aria-describedby"?: string; "aria-invalid"?: unknown };
    if (props.id !== htmlFor) return child;
    return cloneElement(child as ReactElement<Record<string, unknown>>, {
      "aria-describedby": props["aria-describedby"] ?? (error || hint ? messageId : undefined),
      "aria-invalid": props["aria-invalid"] ?? (error ? true : undefined),
    });
  });
  return (
    <div className={clsx("zl-field-group flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
          {label}
          {required && (
            <span className="ml-1 text-again" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {aside}
      </div>
      {control}
      {error ? (
        <FieldError id={messageId}>{error}</FieldError>
      ) : hint ? (
        <p className="text-meta text-ink-3" id={messageId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** The message under a control that needs fixing (Field shows it; groups without a Field use it directly). */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p className="mt-0.5 flex animate-reveal items-start gap-1.5 text-meta text-again" role="alert" id={id}>
      <span className="mt-[3px] flex size-3.5 shrink-0 items-center justify-center rounded-full bg-again text-3xs font-bold leading-none text-surface" aria-hidden="true">
        !
      </span>
      {children}
    </p>
  );
}

/**
 * "12 / 500" in the corner of a text control: the count against the limit (just the count when
 * there is none). At the limit it turns red and says so; the control's maxLength stops more input.
 */
export function CharCount({ length, max, className }: { length: number; max?: number; className?: string }) {
  const full = max !== undefined && length >= max;
  return (
    <span
      aria-live={full ? "polite" : undefined}
      className={clsx(
        "tabular pointer-events-none whitespace-nowrap rounded-md px-1.5 py-0.5 text-2xs leading-none transition-colors duration-200",
        full ? "bg-again-soft font-semibold text-again" : "bg-surface/85 text-ink-3",
        className,
      )}
    >
      {max === undefined ? `${length} 字` : `${length} / ${max}`}
      {full && <span className="sr-only">，已达到字数上限</span>}
    </span>
  );
}

/** Characters as the browser counts them for maxLength (UTF-16 units), so the two always agree. */
const lengthOf = (v: unknown) => (typeof v === "string" ? v.length : typeof v === "number" ? String(v).length : 0);

/**
 * A single-line input. A text input with a maxLength shows its count while focused (and always
 * once full, in red); `showCount={false}` turns that off. With a count, `wrapperClassName` sizes
 * the wrapper (put widths there, not in className).
 */
export function Input({ className, showCount, wrapperClassName, ...rest }: InputHTMLAttributes<HTMLInputElement> & { showCount?: boolean; wrapperClassName?: string; ref?: Ref<HTMLInputElement> }) {
  const [typed, setTyped] = useState(() => lengthOf(rest.defaultValue));
  const counted = (showCount ?? (rest.type === undefined || rest.type === "text" || rest.type === "search")) && rest.maxLength !== undefined;
  if (!counted) return <input className={clsx(controlClass, "h-11", className)} {...rest} />;
  const length = rest.value !== undefined ? lengthOf(rest.value) : typed;
  const full = length >= rest.maxLength!;
  return (
    <span className={clsx("group/count relative block", wrapperClassName)}>
      <input
        className={clsx(controlClass, "h-11 pr-20", className)}
        {...rest}
        onChange={(e) => {
          setTyped(e.target.value.length);
          rest.onChange?.(e);
        }}
      />
      <CharCount length={length} max={rest.maxLength} className={clsx("absolute top-1/2 right-2.5 -translate-y-1/2", !full && "opacity-0 group-focus-within/count:opacity-100")} />
    </span>
  );
}

/**
 * Multi-line text: grows with its content from `rows` up to about 60% of the screen, then
 * scrolls (no drag handle to resize it by hand), with the character count — against maxLength
 * when there is one — in the bottom-right corner. `showCount={false}` hides the count. Inside a
 * form, Ctrl / ⌘ + Enter submits it.
 */
export function Textarea({ className, showCount = true, rows = 4, style, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { showCount?: boolean; ref?: Ref<HTMLTextAreaElement> }) {
  const [typed, setTyped] = useState(() => lengthOf(rest.defaultValue));
  const length = rest.value !== undefined ? lengthOf(rest.value) : typed;
  return (
    <span className="relative block">
      <textarea
        rows={rows}
        className={clsx(controlClass, "block max-h-[60vh] resize-none overflow-y-auto pt-3 leading-relaxed [field-sizing:content]", showCount ? "pb-8" : "pb-3", className)}
        // field-sizing ignores rows, so rows become the minimum height (lines + padding).
        style={{ minHeight: `calc(${rows} * 1.625em + ${showCount ? "2.75rem" : "1.5rem"})`, ...style }}
        {...rest}
        onChange={(e) => {
          setTyped(e.target.value.length);
          rest.onChange?.(e);
        }}
        onKeyDown={(e) => {
          rest.onKeyDown?.(e);
          // Ctrl / ⌘ + Enter submits the surrounding form (Enter alone is a new line).
          if (!e.defaultPrevented && e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.currentTarget.form) {
            e.preventDefault();
            e.currentTarget.form.requestSubmit();
          }
        }}
      />
      {showCount && <CharCount length={length} max={rest.maxLength} className="absolute right-2.5 bottom-2" />}
    </span>
  );
}

export { Select } from "./select";
