"use client";

import { clsx } from "clsx";
import { Check, ChevronDown, X } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { useFlip } from "@/lib/motion/flip";
import { SearchField } from "@/components/ui/search-field";
import { labelAttrs, type LabelColor } from "@/lib/taxonomy";

export type PickerOption = { id: string; name: string; color?: LabelColor | null; count?: number };

const LIMIT = 24;

/**
 * Many topics or tags, folded into one control: the chosen ones stay visible as removable labels
 * and the full list (searchable, with counts) opens on demand, so long lists never sprawl over
 * the page. Used wherever several topics / tags are picked (study plans, exams).
 */
export function TaxonomyMultiPicker({
  label,
  kind,
  options,
  value,
  onChange,
  emptyText,
  hint,
  extra,
}: {
  /** e.g. "包含的专题". */
  label: string;
  kind: "专题" | "标签";
  options: PickerOption[];
  value: string[];
  onChange: (ids: string[]) => void;
  /** Shown in the summary when nothing is chosen (e.g. "不选即全部"). */
  emptyText: string;
  hint?: string;
  /** Extra choices at the end of the list (e.g. 未分类). */
  extra?: PickerOption[];
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const every = useMemo(() => [...options, ...(extra ?? [])], [options, extra]);
  const chosen = value.map((v) => every.find((o) => o.id === v)).filter((o): o is PickerOption => !!o);
  const q = query.trim().toLowerCase();
  const matched = every.filter((o) => !q || o.name.toLowerCase().includes(q));
  const shown = all || q ? matched : matched.slice(0, LIMIT);
  const toggle = (oid: string) => onChange(value.includes(oid) ? value.filter((v) => v !== oid) : [...value, oid]);
  const row = useRef<HTMLDivElement>(null);
  // Chips close up (or make room) smoothly when one is removed or added.
  useFlip(row, `${value.join(",")}|${open}`);

  return (
    <fieldset className="min-w-0">
      <legend className="mb-2.5 text-sm font-medium">{label}</legend>
      <div className={clsx("rounded-xl border bg-surface shadow-[inset_0_1px_2px_rgb(var(--shade)/0.05),0_1px_0_var(--edge-light)] transition-[border-color,box-shadow] duration-300", open ? "border-pine/60 shadow-[0_0_0_3px_color-mix(in_oklab,var(--pine)_10%,transparent)]" : "border-field-line hover:border-[color-mix(in_oklab,var(--ink)_30%,var(--field-line))]")}>
        <div ref={row} className="flex flex-wrap items-center gap-1.5 p-2">
          {chosen.length === 0 ? (
            <span className="px-1.5 text-sm text-ink-3">{emptyText}</span>
          ) : (
            chosen.map((o) => (
              <span
                key={o.id}
                data-flip={o.id}
                {...labelAttrs(o.color)}
                className={clsx(
                  "inline-flex h-8 animate-pop items-center gap-1 rounded-full pr-1 pl-3 text-meta",
                  o.color ? "bg-[var(--label-bg)] text-[var(--label-fg)]" : "bg-pine-soft text-pine",
                )}
              >
                {o.name}
                <button type="button" onClick={() => toggle(o.id)} aria-label={`移除${kind}「${o.name}」`} className="flex size-6 items-center justify-center rounded-full hover:bg-black/5">
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            ))
          )}
          <span data-flip="__actions" className="ml-auto flex items-center gap-1">
            {chosen.length > 1 && (
              <button type="button" onClick={() => onChange([])} className="h-8 rounded-full px-2.5 text-xs text-ink-3 hover:bg-wash-2 hover:text-ink">
                清空
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              aria-controls={`${id}-panel`}
              className={clsx("zl-press inline-flex h-8 items-center gap-1 rounded-full px-3 text-meta font-medium", open ? "bg-pine text-on-pine" : "bg-wash-2 text-ink-2 hover:bg-wash-3 hover:text-ink")}
            >
              {open ? "完成" : chosen.length ? `调整${kind}` : `选择${kind}`}
              {/* How many are picked out of how many there are; a bare number read as either. */}
              <span className="tabular opacity-70">{chosen.length ? `已选 ${chosen.length}/${every.length}` : `共 ${every.length} 个`}</span>
              <ChevronDown className={clsx("size-3.5 transition-transform duration-300", open && "rotate-180")} aria-hidden="true" />
            </button>
          </span>
        </div>
        {/* Grid rows animate the height without measuring. */}
        <div id={`${id}-panel`} className={clsx("grid transition-[grid-template-rows,opacity] duration-300 ease-out", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")} inert={!open}>
          <div className="min-h-0 overflow-hidden">
            <div className="space-y-3 border-t border-line p-3">
              <SearchField value={query} onValueChange={setQuery} placeholder={`搜索${kind}`} aria-label={`搜索${kind}`} inputClassName="h-10 text-sm" />
              {matched.length === 0 ? (
                <p className="px-1 text-meta text-ink-3">没有匹配的{kind}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={`可选的${kind}`}>
                  {shown.map((o) => {
                    const on = value.includes(o.id);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(o.id)}
                        {...labelAttrs(o.color)}
                        className={clsx(
                          "zl-press inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-meta",
                          on ? "border-pine bg-pine text-on-pine" : o.color ? "border-transparent bg-[var(--label-bg)] text-[var(--label-fg)] hover:opacity-85" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                        )}
                      >
                        {on ? <Check className="size-3.5 shrink-0 animate-pop" aria-hidden="true" /> : o.color ? <span className="size-1.5 shrink-0 rounded-full bg-[var(--label-fg)]" aria-hidden="true" /> : null}
                        <span className="truncate">{o.name}</span>
                        {o.count !== undefined && <span className={clsx("tabular text-2xs", on ? "opacity-70" : "opacity-60")}>{o.count}</span>}
                      </button>
                    );
                  })}
                  {!q && matched.length > LIMIT && (
                    <button type="button" onClick={() => setAll(!all)} className="h-8 px-2 text-meta text-pine hover:underline">
                      {all ? "收起" : `显示全部 ${matched.length} 个`}
                    </button>
                  )}
                </div>
              )}
              {hint && <p className="px-1 text-xs text-ink-3">{hint}</p>}
            </div>
          </div>
        </div>
      </div>
    </fieldset>
  );
}
