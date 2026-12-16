"use client";

import { clsx } from "clsx";
import { Glide } from "@/components/ui/glide";
import { Check, ChevronDown } from "lucide-react";
import { Children, isValidElement, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { usePresence } from "@/lib/motion/presence";
import { controlClass } from "./control";
import { Dialog } from "./dialog";
import { Portal, useAnchoredPosition, useDismiss, useIsCompact } from "./overlay";
import { scrollArea } from "./scroll-area";

type Opt = { value: string; label: ReactNode; text: string; disabled?: boolean };
type ChangeEvent = { target: { value: string; name?: string }; currentTarget: { value: string; name?: string } };

export type SelectProps = {
  id?: string;
  name?: string;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (e: ChangeEvent) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  /**
   * A filter whose empty option means "any": choosing the selected option again clears it
   * (back to the empty option), the way a checked box unchecks.
   */
  clearable?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-describedby"?: string;
};

const textOf = (n: ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(textOf).join("") : isValidElement(n) ? textOf((n.props as { children?: ReactNode }).children) : "";

function collect(children: ReactNode, out: Opt[] = []): Opt[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const el = c as ReactElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>;
    if (el.type === "option") {
      const label = el.props.children;
      out.push({ value: String(el.props.value ?? textOf(label)), label, text: textOf(label), disabled: el.props.disabled });
    } else if (el.props.children) collect(el.props.children, out);
  });
  return out;
}

function typeahead(prev: { text: string; at: number }, key: string, at: number) {
  return { text: (at - prev.at < 600 ? prev.text : "") + key.toLowerCase(), at };
}

/**
 * The app's select: same API as a native <select> with <option> children, rendered as a
 * listbox (floating panel on larger screens, bottom sheet on phones) with keyboard support.
 */
export function Select({ id, name, value, defaultValue, onChange, children, className, disabled, placeholder = "请选择", clearable, ...aria }: SelectProps) {
  const options = useMemo(() => collect(children), [children]);
  const [inner, setInner] = useState(String(defaultValue ?? options[0]?.value ?? ""));
  const current = value !== undefined ? String(value) : inner;
  const selected = options.find((o) => o.value === current);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const compact = useIsCompact();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const autoId = useId();
  const triggerId = id ?? autoId;
  const { mounted, state } = usePresence(open && !compact, 160);
  const typed = useRef({ text: "", at: 0 });

  const close = useCallback(() => setOpen(false), []);
  useDismiss(open && !compact, close, useMemo(() => [trigger, panel], []));
  useAnchoredPosition(trigger, panel, mounted, { matchWidth: true });

  const empty = clearable ? options.find((o) => o.value === "") : undefined;
  const choose = (picked: Opt) => {
    if (picked.disabled) return;
    const o = empty && picked.value === current && picked.value !== "" ? empty : picked;
    if (value === undefined) setInner(o.value);
    const e = { target: { value: o.value, name }, currentTarget: { value: o.value, name } };
    onChange?.(e);
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const openAt = (idx?: number) => {
    setActive(idx ?? Math.max(0, options.findIndex((o) => o.value === current)));
    setOpen(true);
  };
  const move = (d: number) => {
    let i = active;
    for (let n = 0; n < options.length; n++) {
      i = (i + d + options.length) % options.length;
      if (!options[i].disabled) break;
    }
    setActive(i);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openAt();
      }
      return;
    }
    const nav: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Home: () => setActive(0),
      End: () => setActive(options.length - 1),
    };
    if (nav[e.key]) {
      e.preventDefault();
      nav[e.key]();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (options[active]) choose(options[active]);
    } else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1) {
      // Type-ahead: jump to the first option starting with the typed text.
      typed.current = typeahead(typed.current, e.key, e.timeStamp);
      const i = options.findIndex((o) => o.text.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) setActive(i);
    }
  };

  // Keep the active option in view.
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const list = (sheet: boolean) => (
    <ul id={listId} role="listbox" aria-labelledby={triggerId} tabIndex={-1} className={clsx("relative outline-none", sheet ? "grid gap-1 pb-2" : clsx("max-h-[min(320px,var(--available-h,320px))] overscroll-contain p-1.5", scrollArea()))}>
      {!sheet && <Glide follow={`[data-index="${active}"]:not([aria-disabled="true"])`} deps={[active, open, options.length]} className="rounded-lg bg-wash-2" />}
      {options.map((o, i) => {
        const isSel = o.value === current;
        return (
          <li
            key={o.value}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={isSel}
            aria-disabled={o.disabled || undefined}
            data-index={i}
            data-value={o.value}
            style={{ ["--i" as string]: Math.min(i, 8) }}
            onPointerMove={() => !o.disabled && setActive(i)}
            onClick={() => choose(o)}
            className={clsx(
              "relative z-10 flex cursor-pointer items-center gap-2.5 rounded-lg text-body transition-colors duration-150",
              sheet ? "min-h-13 px-4" : "zl-stagger min-h-10 px-3 py-2 text-sm",
              o.disabled && "cursor-not-allowed opacity-40",
              i === active && !o.disabled ? (sheet ? "bg-pine-soft text-ink" : "text-ink") : "text-ink-2",
              isSel && "font-medium text-pine",
            )}
          >
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            <Check className={clsx("size-4 shrink-0 text-pine transition-[opacity,transform] duration-200", isSel ? "scale-100 opacity-100" : "scale-50 opacity-0")} aria-hidden="true" />
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && !compact ? `${listId}-${active}` : undefined}
        data-value={current}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openAt())}
        onKeyDown={onKey}
        data-open={open || undefined}
        className={clsx(controlClass, "zl-press flex h-11 items-center gap-2 text-left", className)}
        {...aria}
      >
        <span className={clsx("min-w-0 flex-1 truncate", !selected && "text-ink-3")}>{selected?.label ?? placeholder}</span>
        <ChevronDown className={clsx("size-4 shrink-0 text-ink-3 transition-transform duration-300 [transition-timing-function:var(--spring-bouncy)]", open && "rotate-180 text-pine")} aria-hidden="true" />
      </button>
      {name && <input type="hidden" name={name} value={current} />}
      {mounted && !compact && (
        <Portal>
          <div ref={panel} data-state={state} className="zl-overlay fixed z-[80] min-w-40 overflow-hidden zl-popover" onKeyDown={onKey}>
            {list(false)}
          </div>
        </Portal>
      )}
      {compact && (
        <Dialog open={open} onClose={close} title={aria["aria-label"] ?? "请选择"} size="sm">
          {list(true)}
        </Dialog>
      )}
    </>
  );
}
