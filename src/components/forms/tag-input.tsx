"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { controlClass } from "@/components/ui/field";
import { LIMITS } from "@/lib/validation/limits";
import { clsx } from "clsx";

export function TagInput({
  id,
  value,
  onChange,
  suggestions = [],
  invalid,
}: {
  id: string;
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  invalid?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const full = value.length >= LIMITS.tagsPerItem;

  function commit(raw: string) {
    const parts = raw
      .split(/[,，|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return;
    const next = [...value];
    for (const p of parts) {
      if (next.length >= LIMITS.tagsPerItem) break;
      if (!next.some((t) => t.toLowerCase() === p.toLowerCase())) next.push(p.slice(0, LIMITS.tagNameMax));
    }
    onChange(next);
    setDraft("");
  }

  return (
    <div
      className={clsx(controlClass, "flex min-h-11 flex-wrap items-center gap-1.5 py-1.5")}
      aria-invalid={invalid || undefined}
    >
      {value.map((t) => (
        <span key={t} className="inline-flex h-7 items-center gap-1 rounded-lg bg-paper-2 pl-2.5 pr-1 text-sm text-ink-2">
          {t}
          <button
            type="button"
            onClick={() => onChange(value.filter((x) => x !== t))}
            className="flex size-6 items-center justify-center rounded-md text-ink-3 hover:bg-line hover:text-ink"
            aria-label={`移除标签 ${t}`}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        id={id}
        list={`${id}-list`}
        value={draft}
        disabled={full}
        onChange={(e) => {
          const v = e.target.value;
          if (/[,，|]/.test(v)) commit(v);
          else setDraft(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Backspace" && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => commit(draft)}
        placeholder={full ? `最多 ${LIMITS.tagsPerItem} 个` : value.length ? "" : "输入后按回车或逗号"}
        className="h-8 min-w-24 flex-1 bg-transparent text-body outline-none placeholder:text-ink-3"
      />
      <datalist id={`${id}-list`}>
        {suggestions.filter((s) => !value.includes(s)).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}
