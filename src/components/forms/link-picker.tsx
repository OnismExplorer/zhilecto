"use client";

import { Plus, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { controlClass } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { callAction, type ActionResult } from "@/lib/result";
import { clsx } from "clsx";
import { scrollArea } from "@/components/ui/scroll-area";

export type PickerItem = { id: string; label: string; meta?: string | null };

/** Searchable multi-select used to link questions ⇄ knowledge items. */
export function LinkPicker({
  id,
  value,
  onChange,
  search,
  placeholder,
  emptyHint,
}: {
  id: string;
  value: PickerItem[];
  onChange: (items: PickerItem[]) => void;
  search: (q: string) => Promise<ActionResult<PickerItem[]>>;
  placeholder: string;
  emptyHint: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PickerItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await callAction(() => search(q));
      if (cancelled) return;
      setLoading(false);
      if (res.ok) {
        setResults(res.data);
        setError(null);
      } else setError(res.message);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open, search]);

  const selected = new Set(value.map((v) => v.id));

  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-2 flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {value.map((v) => (
            <li key={v.id} className="flex items-center gap-3 px-3.5 py-2">
              <span className="min-w-0 flex-1 truncate text-sm">{v.label}</span>
              {v.meta && <span className="hidden shrink-0 text-xs text-ink-3 sm:inline">{v.meta}</span>}
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.id !== v.id))}
                className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 hover:text-again"
                aria-label={`取消关联 ${v.label}`}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="zl-field-wrap relative">
        <Search className="zl-field-icon pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
        <input
          id={id}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className={clsx(controlClass, "h-11 pl-10")}
          autoComplete="off"
        />
        {loading && <Spinner className="absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-ink-3" />}
      </div>
      {open && (
        <div className="mt-2 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
          {error ? (
            <p className="px-4 py-3 text-sm text-again">{error}</p>
          ) : results && results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-3">{emptyHint}</p>
          ) : (
            <ul className={clsx("max-h-64", scrollArea())}>
              {(results ?? []).map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={selected.has(r.id)}
                    onClick={() => onChange([...value, r])}
                    className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors hover:bg-surface-2 disabled:opacity-50"
                  >
                    <Plus className="size-4 shrink-0 text-pine" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    {r.meta && <span className="shrink-0 text-xs text-ink-3">{r.meta}</span>}
                    {selected.has(r.id) && <span className="shrink-0 text-xs text-ink-3">已关联</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-line px-4 py-2 text-right">
            <button type="button" className="text-xs text-ink-3 hover:text-ink" onClick={() => setOpen(false)}>
              收起
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
