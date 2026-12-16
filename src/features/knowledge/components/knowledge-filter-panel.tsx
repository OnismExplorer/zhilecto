"use client";

import { clsx } from "clsx";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { labelAttrs, type LabelColor } from "@/lib/taxonomy";
import { knowledgeFilterQuery } from "../filters";
import type { KnowledgeFilters } from "../service";
import { SearchField } from "@/components/ui/search-field";

type Option = { id: string; name: string; color: LabelColor | null; count: number };

const LIMIT = 24;

/**
 * Topic and tag filters of the knowledge base, folded into one "筛选" control: the active filters
 * stay visible as removable chips; the full lists (searchable, with counts) open on demand.
 */
export function KnowledgeFilterPanel({ filters: f, topics, tags }: { filters: KnowledgeFilters; topics: Option[]; tags: Option[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const href = (patch: Partial<KnowledgeFilters>) => `/knowledge${knowledgeFilterQuery({ ...f, ...patch, page: 1 })}`;
  const topic = f.topic === "none" ? { id: "none", name: "未分类", color: null, count: 0 } : topics.find((t) => t.id === f.topic);
  const tag = tags.find((t) => t.id === f.tag);
  const active = [topic && { key: "topic", label: `专题：${topic.name}`, color: topic.color, clear: href({ topic: undefined }) }, f.tag && { key: "tag", label: `标签：${tag?.name ?? "已删除的标签"}`, color: tag?.color ?? null, clear: href({ tag: undefined }) }].filter(Boolean) as { key: string; label: string; color: LabelColor | null; clear: string }[];
  const match = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pick = (list: Option[]) => list.filter((o) => !q || o.name.toLowerCase().includes(q));
    return { topics: pick(topics), tags: pick(tags) };
  }, [query, topics, tags]);
  if (!topics.length && !tags.length) return null;

  const chip = (o: Option, on: boolean, to: string) => (
    <Link
      key={o.id}
      href={to}
      onClick={() => setOpen(false)}
      aria-current={on ? "true" : undefined}
      {...labelAttrs(o.color)}
      className={clsx(
        "zl-press inline-flex h-8 max-w-full shrink-0 items-center gap-1.5 rounded-full border px-3 text-meta",
        on ? "border-pine bg-pine text-on-pine" : o.color ? "border-transparent bg-[var(--label-bg)] text-[var(--label-fg)] hover:opacity-85" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {o.color && !on && <span className="size-1.5 shrink-0 rounded-full bg-[var(--label-fg)]" aria-hidden="true" />}
      <span className="truncate">{o.name}</span>
      {o.count > 0 && <span className={clsx("tabular text-2xs", on ? "text-on-pine/70" : "opacity-60")}>{o.count}</span>}
    </Link>
  );
  const section = (title: string, list: Option[], current: string | undefined, key: "topic" | "tag", extra?: React.ReactNode) => (
    <div>
      <h3 className="mb-2 text-xs font-medium text-ink-3">
        {title} <span className="tabular">{list.length}</span>
      </h3>
      {list.length ? (
        <div className="flex flex-wrap gap-1.5">
          {(all || query ? list : list.slice(0, LIMIT)).map((o) => chip(o, current === o.id, href({ [key]: current === o.id ? undefined : o.id })))}
          {extra}
        </div>
      ) : (
        <p className="text-meta text-ink-3">没有匹配的{title}</p>
      )}
    </div>
  );

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="knowledge-filters"
          className={clsx(
            "zl-press inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm",
            open || active.length ? "border-pine/40 bg-pine-soft text-pine" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
          )}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          筛选专题与标签
          {active.length > 0 && <span className="tabular flex size-5 items-center justify-center rounded-full bg-pine text-2xs text-on-pine">{active.length}</span>}
          <ChevronDown className={clsx("size-4 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
        </button>
        {active.map((a) => (
          <span key={a.key} {...labelAttrs(a.color)} className={clsx("inline-flex h-8 items-center gap-1 rounded-full pr-1 pl-3 text-meta", a.color ? "bg-[var(--label-bg)] text-[var(--label-fg)]" : "bg-paper-2 text-ink-2")}>
            {a.label}
            <Link href={a.clear} aria-label={`清除${a.label}`} className="flex size-6 items-center justify-center rounded-full hover:bg-black/5">
              <X className="size-3.5" aria-hidden="true" />
            </Link>
          </span>
        ))}
        {active.length > 1 && (
          <Link href={href({ topic: undefined, tag: undefined })} className="text-sm text-pine hover:underline">
            全部清除
          </Link>
        )}
      </div>
      {/* Grid rows animate the height without measuring. */}
      <div id="knowledge-filters" className={clsx("grid transition-[grid-template-rows,opacity] duration-300 ease-out", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")} inert={!open}>
        <div className="min-h-0 overflow-hidden">
          <div className="mt-3 space-y-4 rounded-2xl border border-line bg-surface p-4 shadow-soft">
            <SearchField value={query} onValueChange={setQuery} placeholder="搜索专题或标签" aria-label="搜索专题或标签" inputClassName="h-10 text-sm" />
            {section("专题", match.topics, f.topic, "topic", !query && chip({ id: "none", name: "未分类", color: null, count: 0 }, f.topic === "none", href({ topic: f.topic === "none" ? undefined : "none" })))}
            {tags.length > 0 && section("标签", match.tags, f.tag, "tag")}
            {!query && (topics.length > LIMIT || tags.length > LIMIT) && (
              <button type="button" onClick={() => setAll(!all)} className="text-sm text-pine hover:underline">
                {all ? "收起" : "显示全部"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
