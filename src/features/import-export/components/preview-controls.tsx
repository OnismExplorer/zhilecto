"use client";

import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";
import { Segmented } from "@/components/ui/choice";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { scrollArea } from "@/components/ui/scroll-area";

export type PreviewFilter<T> = { value: string; label: string; test: (item: T) => boolean };

/**
 * Filtering, search and paging for long import previews (hundreds of rows), so the list stays
 * short and the confirm action never needs a long scroll.
 */
export function usePreviewList<T>(items: T[], filters: PreviewFilter<T>[], text: (item: T) => string) {
  const [status, setStatusRaw] = useState(filters[0]?.value ?? "all");
  const [query, setQueryRaw] = useState("");
  const [pageSize, setPageSizeRaw] = useState(10);
  const [page, setPage] = useState(1);
  const filter = filters.find((f) => f.value === status) ?? filters[0];
  const counts = useMemo(() => Object.fromEntries(filters.map((f) => [f.value, items.filter(f.test).length])), [filters, items]);
  const matched = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => filter.test(i) && (!q || text(i).toLowerCase().includes(q)));
  }, [items, filter, query, text]);
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  const current = Math.min(page, pages);
  const visible = matched.slice((current - 1) * pageSize, current * pageSize);
  // Changing what is shown starts again at the first page.
  const setStatus = (v: string) => (setStatusRaw(v), setPage(1));
  const setQuery = (v: string) => (setQueryRaw(v), setPage(1));
  const setPageSize = (v: number) => (setPageSizeRaw(v), setPage(1));
  /** A new page size, staying on the page that holds the first item shown so far. */
  const setPageSizeKeeping = (v: number, p: number) => (setPageSizeRaw(v), setPage(p));
  return { status, setStatus, query, setQuery, pageSize, setPageSize, setPageSizeKeeping, page: current, pages, setPage, visible, matched, counts };
}

export function PreviewToolbar<T>({
  list,
  filters,
  searchPlaceholder,
  actions,
}: {
  list: ReturnType<typeof usePreviewList<T>>;
  filters: PreviewFilter<T>[];
  searchPlaceholder: string;
  actions?: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className={clsx("-mx-1 px-1 pb-1", scrollArea("x"))}>
        <Segmented
          size="sm"
          aria-label="筛选"
          value={list.status}
          onChange={list.setStatus}
          options={filters.map((f) => ({ value: f.value, label: `${f.label} ${list.counts[f.value] ?? 0}` }))}
          className="flex-nowrap whitespace-nowrap"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchField value={list.query} onValueChange={list.setQuery} placeholder={searchPlaceholder} aria-label="搜索预览" className="min-w-48 flex-1" inputClassName="h-10 text-sm" />
        {actions}
      </div>
    </div>
  );
}

export function PreviewPager<T>({ list, className }: { list: ReturnType<typeof usePreviewList<T>>; className?: string }) {
  if (list.matched.length === 0) return <p className={clsx("text-xs text-ink-3", className)}>没有匹配的条目</p>;
  return (
    <Pagination
      className={className}
      page={list.page}
      total={list.matched.length}
      pageSize={list.pageSize}
      pageSizeOptions={[20, 50, 100]}
      onChange={(p, size) => (size !== list.pageSize ? list.setPageSizeKeeping(size, p) : list.setPage(p))}
    />
  );
}
