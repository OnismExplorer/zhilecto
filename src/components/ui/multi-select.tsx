"use client";

import { clsx } from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { usePresence } from "@/lib/motion/presence";
import { Button } from "./button";
import { controlClass } from "./control";
import { Dialog } from "./dialog";
import { Portal, useAnchoredPosition, useDismiss, useIsCompact } from "./overlay";
import { scrollArea } from "./scroll-area";

export type MultiOption = {
  value: string;
  label: ReactNode;
  /** Plain text for search and the trigger summary (defaults to label when it is a string). */
  text?: string;
  /** Shown after the label, e.g. a question count. */
  hint?: ReactNode;
  /** Indent for nested topics. */
  depth?: number;
  disabled?: boolean;
};

/** Long lists get a search box. */
const SEARCH_FROM = 9;

/**
 * A dropdown of checkboxes for filters that take several values (专题, 标签, 题型…): each option
 * toggles on a click (a second click clears it) and the panel stays open until 完成 or a click
 * outside. Nothing chosen means "any", shown as the placeholder. A floating panel on larger
 * screens, a bottom sheet on phones; ↑↓ move, Space / Enter toggle, Esc closes.
 */
export function MultiSelect({
  id,
  name,
  values,
  onChange,
  options,
  placeholder = "全部",
  unit = "项",
  className,
  disabled,
  "aria-label": ariaLabel,
}: {
  id?: string;
  /** Submitted as one hidden input per value. */
  name?: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: MultiOption[];
  /** The trigger's text when nothing is chosen (e.g. 全部专题). */
  placeholder?: string;
  /** Counted in the summary: "计算机网络 等 3 个专题". */
  unit?: string;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const compact = useIsCompact();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const autoId = useId();
  const triggerId = id ?? autoId;
  const { mounted, state } = usePresence(open && !compact, 160);
  const textOf = (o: MultiOption) => o.text ?? (typeof o.label === "string" ? o.label : o.value);

  const searchable = options.length >= SEARCH_FROM;
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? options.filter((o) => (o.text ?? (typeof o.label === "string" ? o.label : o.value)).toLowerCase().includes(q)) : options), [options, q]);
  const chosen = options.filter((o) => values.includes(o.value));

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);
  useDismiss(open && !compact, close, useMemo(() => [trigger, panel], []));
  useAnchoredPosition(trigger, panel, mounted, { matchWidth: true });

  const toggle = (o: MultiOption) => {
    if (o.disabled) return;
    // Keep the options' order, whatever order they were picked in.
    const next = values.includes(o.value) ? values.filter((v) => v !== o.value) : options.filter((x) => x.value === o.value || values.includes(x.value)).map((x) => x.value);
    onChange(next);
  };
  const openPanel = () => {
    setActive(0);
    setOpen(true);
  };
  const move = (d: number) => {
    if (!shown.length) return;
    let i = active;
    for (let n = 0; n < shown.length; n++) {
      i = (i + d + shown.length) % shown.length;
      if (!shown[i].disabled) break;
    }
    setActive(i);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openPanel();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" || (e.key === " " && e.target !== search.current)) {
      e.preventDefault();
      if (shown[active]) toggle(shown[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      trigger.current?.focus({ preventScroll: true });
    } else if (e.key === "Tab") close();
  };

  // The search box takes the keys while the panel is open; the active option stays in view.
  useEffect(() => {
    if (open && searchable && !compact) requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
  }, [open, searchable, compact]);
  useEffect(() => {
    if (!open) return;
    (compact ? document : panel.current)?.querySelector<HTMLElement>(`[data-ms="${listId}"] [data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, compact, listId]);

  const summary =
    chosen.length === 0 ? placeholder : chosen.length === 1 ? textOf(chosen[0]) : `${textOf(chosen[0])} 等 ${chosen.length} 个${unit}`;

  const body = (sheet: boolean) => (
    <div data-ms={listId}>
      {searchable && (
        <div className={clsx(sheet ? "pb-2" : "border-b border-line p-1.5")}>
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={sheet ? undefined : onKey}
            placeholder={`搜索${unit === "项" ? "" : unit}`}
            aria-label={`搜索${ariaLabel ?? ""}`}
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
            className={clsx(controlClass, "h-9 text-sm")}
          />
        </div>
      )}
      <ul
        id={listId}
        role="listbox"
        aria-multiselectable="true"
        aria-labelledby={triggerId}
        tabIndex={-1}
        className={clsx("outline-none", sheet ? "grid gap-1 pb-2" : clsx("max-h-[min(300px,var(--available-h,300px))] overscroll-contain p-1.5", scrollArea()))}
      >
        {shown.map((o, i) => {
          const on = values.includes(o.value);
          return (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={on}
              aria-disabled={o.disabled || undefined}
              data-index={i}
              onPointerMove={() => !o.disabled && setActive(i)}
              // Keep focus where it is (the search box or the trigger) while toggling.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => toggle(o)}
              style={{ paddingLeft: o.depth ? `${0.75 + o.depth * 1}rem` : undefined }}
              className={clsx(
                "flex cursor-pointer items-center gap-3 rounded-lg transition-colors duration-150",
                sheet ? "min-h-12 px-3 text-body" : "min-h-10 px-3 py-2 text-sm",
                o.disabled && "cursor-not-allowed opacity-40",
                i === active && !o.disabled ? "bg-wash-2 text-ink" : "text-ink-2",
              )}
            >
              <span
                aria-hidden="true"
                className={clsx(
                  "flex size-[18px] shrink-0 items-center justify-center rounded-md border transition-[background-color,border-color] duration-200",
                  on ? "border-pine bg-pine text-on-pine" : "border-field-line bg-surface",
                )}
              >
                <Check className={clsx("size-3 transition-[opacity,transform] duration-200", on ? "scale-100 opacity-100" : "scale-50 opacity-0")} strokeWidth={3} />
              </span>
              <span className={clsx("min-w-0 flex-1 truncate", on && "font-medium text-ink")}>{o.label}</span>
              {o.hint !== undefined && <span className="tabular shrink-0 text-xs text-ink-3">{o.hint}</span>}
            </li>
          );
        })}
        {!shown.length && <li className="px-3 py-6 text-center text-sm text-ink-3">没有匹配的{unit === "项" ? "选项" : unit}</li>}
      </ul>
      {!sheet && (
        <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-ink-3">
          <span className="tabular">{values.length ? `已选 ${values.length} 个` : `不选即${placeholder}`}</span>
          <span className="flex gap-1">
            {values.length > 0 && (
              <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => onChange([])} className="rounded-md px-2 py-1 font-medium text-ink-2 hover:bg-wash-2">
                清空
              </button>
            )}
            <button type="button" onClick={close} className="rounded-md px-2 py-1 font-medium text-pine hover:bg-pine-soft">
              完成
            </button>
          </span>
        </div>
      )}
    </div>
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
        aria-activedescendant={open && !compact && !searchable && shown[active] ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel && `${ariaLabel}：${chosen.length ? `已选 ${chosen.map(textOf).join("、")}` : placeholder}`}
        disabled={disabled}
        onClick={() => (open ? close() : openPanel())}
        onKeyDown={onKey}
        data-open={open || undefined}
        className={clsx(controlClass, "zl-press flex h-11 items-center gap-2 text-left", className)}
      >
        <span className={clsx("min-w-0 flex-1 truncate", !chosen.length && "text-ink-3")}>{summary}</span>
        {chosen.length > 1 && <span className="tabular flex h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-pine px-1.5 text-2xs font-medium text-on-pine">{chosen.length}</span>}
        <ChevronDown className={clsx("size-4 shrink-0 text-ink-3 transition-transform duration-300 [transition-timing-function:var(--spring-bouncy)]", open && "rotate-180 text-pine")} aria-hidden="true" />
      </button>
      {name && values.map((v) => <input key={v} type="hidden" name={name} value={v} />)}
      {mounted && !compact && (
        <Portal>
          <div ref={panel} data-state={state} className="zl-overlay zl-popover fixed z-[80] min-w-56 overflow-hidden" onKeyDown={searchable ? undefined : onKey}>
            {body(false)}
          </div>
        </Portal>
      )}
      {compact && (
        <Dialog
          open={open}
          onClose={close}
          title={ariaLabel ?? "请选择"}
          size="sm"
          footer={
            <>
              {values.length > 0 && (
                <Button variant="ghost" onClick={() => onChange([])}>
                  清空
                </Button>
              )}
              <Button variant="primary" onClick={close}>
                完成{values.length ? `（${values.length}）` : ""}
              </Button>
            </>
          }
        >
          {body(true)}
        </Dialog>
      )}
    </>
  );
}
