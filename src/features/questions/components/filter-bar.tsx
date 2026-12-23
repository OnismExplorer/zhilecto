"use client";

import { NotebookPen, SlidersHorizontal, Star, X } from "lucide-react";
import { ToggleChip } from "@/components/ui/choice";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Select } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { useIsCompact } from "@/components/ui/overlay";
import { clsx } from "clsx";
import { QUESTION_TYPES, TYPE_LABEL } from "@/lib/question-types";
import { SearchField } from "@/components/ui/search-field";
import { MultiSelect } from "@/components/ui/multi-select";
import { TaxonomyMultiPicker } from "@/components/content/taxonomy-picker";
import { MASTERY_LABEL } from "../filters";

type Option = { value: string; label: string };

const TYPE_OPTIONS = QUESTION_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }));
const MASTERY_OPTIONS = (["due", "new", "again", "hard", "good"] as const).map((m) => ({ value: m, label: MASTERY_LABEL[m] }));

/** A few choices as toggle chips (the phone sheet's form of a multi-select): tap again to clear. */
function ChipGroup({ label, options, value, onChange }: { label: string; options: Option[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-2.5 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <ToggleChip key={o.value} pressed={on} onChange={() => onChange(on ? value.filter((v) => v !== o.value) : options.filter((x) => x.value === o.value || value.includes(x.value)).map((x) => x.value))}>
              {o.label}
            </ToggleChip>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Pause in typing before the list searches. */
const SEARCH_DELAY_MS = 350;

/** URL-synchronised filters: refresh and back/forward keep the current view. */
export function FilterBar({
  topics,
  tags,
  showMastery = true,
  showSort = true,
  showType = true,
  placeholder = "搜索题干、要点或答案",
  lead,
  panel,
}: {
  topics: Option[];
  tags?: Option[];
  showMastery?: boolean;
  showSort?: boolean;
  showType?: boolean;
  placeholder?: string;
  /** Page-specific filters at the start of the row (knowledge: the topic and tag button, its chips). */
  lead?: ReactNode;
  /** What they open, under the row. */
  panel?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");

  // The URL this bar last asked for, until the router catches up: quick successive changes
  // (ticking two topics in a row) build on it instead of on the URL that is about to change.
  const [pendingQs, setPendingQs] = useState<string | null>(null);
  if (pendingQs !== null && params.toString() === pendingQs) setPendingQs(null);
  const current = pendingQs !== null ? new URLSearchParams(pendingQs) : params;

  function update(patch: Record<string, string | null>) {
    const next = new URLSearchParams(current.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    const s = next.toString();
    setPendingQs(s);
    startTransition(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  }

  // The box follows the URL when something else changes it (back / forward, the search palette).
  const urlQ = params.get("q") ?? "";
  const [seenQ, setSeenQ] = useState(urlQ);
  if (seenQ !== urlQ) {
    setSeenQ(urlQ);
    if (pendingQs === null) setQ(urlQ);
  }
  // Typing searches by itself after a short pause; not while an input method is still composing
  // (拼音 letters are not the query yet).
  const [composing, setComposing] = useState(false);
  const typed = q.trim();
  const waiting = !composing && typed !== (current.get("q") ?? "");
  const currentQs = current.toString();
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => update({ q: typed || null }), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update is new on every render; what it builds on is currentQs
  }, [waiting, typed, currentQs]);

  const status = current.get("status") ?? "active";
  const hasFilters = ["q", "topic", "tag", "mastery", "sort", "starred", "types", "wrong", "knowledge"].some((k) => current.get(k));
  const starred = current.get("starred") === "1";
  const wrong = current.get("wrong") === "1";
  const searching = !!current.get("q");
  const compact = useIsCompact();
  const [sheet, setSheet] = useState(false);
  const activeCount = ["topic", "tag", "mastery", "starred", "types", "wrong", "knowledge", "sort"].filter((k) => current.get(k)).length;
  /** A filter's values from the URL ("a,b"), and back. */
  const list = (key: string) => current.get(key)?.split(",").filter(Boolean) ?? [];
  const setList = (key: string, values: string[]) => update({ [key]: values.length ? values.join(",") : null });
  const toggles = (
    <>
      <ToggleChip size="lg" tone="hard" pressed={starred} onChange={() => update({ starred: starred ? null : "1" })} icon={<Star className={clsx(starred && "fill-current")} aria-hidden="true" />}>
        收藏
      </ToggleChip>
      {showMastery && (
        <ToggleChip size="lg" tone="again" pressed={wrong} onChange={() => update({ wrong: wrong ? null : "1" })} icon={<NotebookPen aria-hidden="true" />}>
          错题
        </ToggleChip>
      )}
    </>
  );
  // With nothing but the toggles to offer, a phone shows them in place instead of behind a sheet.
  const inSheet = topics.length > 0 || !!tags?.length || showType || showMastery || showSort;
  const sortSelect = showSort && (
    <Select
      aria-label="排序"
      value={current.get("sort") ?? (searching ? "relevance" : "updated")}
      onChange={(e) => update({ sort: e.target.value === (searching ? "relevance" : "updated") ? null : e.target.value })}
      className={compact ? "w-full" : "h-10 w-auto! min-w-28 text-sm"}
    >
      {searching && <option value="relevance">相关度</option>}
      <option value="updated">最近更新</option>
      <option value="due">下次复习</option>
      <option value="created">最近创建</option>
    </Select>
  );
  const clearAll = () => {
    setQ("");
    setPendingQs(status === "archived" ? "status=archived" : "");
    startTransition(() => router.replace(status === "archived" ? `${pathname}?status=archived` : pathname, { scroll: false }));
  };

  return (
    <div className="mb-6 space-y-3">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: q.trim() || null });
        }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        className="relative"
      >
        <SearchField
          value={q}
          onValueChange={(v) => {
            setQ(v);
            if (!v && params.get("q")) update({ q: null });
          }}
          onBlur={() => (q.trim() || null) !== params.get("q") && update({ q: q.trim() || null })}
          placeholder={placeholder}
          aria-label="搜索"
          enterKeyHint="search"
          trailing={pending ? <Spinner className="mr-1.5 size-4 text-ink-3" /> : undefined}
        />
      </form>
      {compact ? (
        <div className={clsx("flex items-center gap-2", lead && "flex-wrap")}>
          {lead}
          {inSheet ? (
            <Button variant="secondary" size="sm" onClick={() => setSheet(true)} aria-haspopup="dialog">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              筛选与排序
              {activeCount > 0 && <span className="tabular flex size-5 items-center justify-center rounded-full bg-pine text-2xs text-on-pine">{activeCount}</span>}
            </Button>
          ) : (
            toggles
          )}
        <Segmented
          size="sm"
          aria-label="归档状态"
          className="ml-auto"
          value={status}
          onChange={(v) => update({ status: v === "active" ? null : v })}
          options={[
            { value: "active", label: "使用中" },
            { value: "archived", label: "已归档" },
          ]}
        />
          <Dialog
            open={sheet}
            onClose={() => setSheet(false)}
            title="筛选与排序"
            footer={
              <>
                {hasFilters && (
                  <Button variant="ghost" onClick={clearAll}>
                    清除筛选
                  </Button>
                )}
                <Button variant="primary" onClick={() => setSheet(false)}>
                  完成
                </Button>
              </>
            }
          >
            <div className="space-y-5 pb-2">
              {topics.length > 0 && (
                <TaxonomyMultiPicker label="专题" kind="专题" options={topics.map((t) => ({ id: t.value, name: t.label }))} extra={[{ id: "none", name: "未分类" }]} value={list("topic")} onChange={(v) => setList("topic", v)} emptyText="不选即全部专题" />
              )}
              {tags && tags.length > 0 && <TaxonomyMultiPicker label="标签" kind="标签" options={tags.map((t) => ({ id: t.value, name: t.label }))} value={list("tag")} onChange={(v) => setList("tag", v)} emptyText="不选即全部标签" />}
              {showType && <ChipGroup label="题型" options={TYPE_OPTIONS} value={list("types")} onChange={(v) => setList("types", v)} />}
              {showMastery && <ChipGroup label="掌握程度" options={MASTERY_OPTIONS} value={list("mastery")} onChange={(v) => setList("mastery", v)} />}
              <div className="flex flex-wrap gap-2">{toggles}</div>
              {sortSelect && (
                <div>
                  <p className="mb-2.5 text-sm font-medium">排序</p>
                  {sortSelect}
                </div>
              )}
            </div>
          </Dialog>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {lead}
          {topics.length > 0 && (
            <MultiSelect aria-label="专题" unit="个专题" placeholder="全部专题" options={[...topics, { value: "none", label: "未分类" }]} values={list("topic")} onChange={(v) => setList("topic", v)} className="h-10 w-auto! max-w-56 min-w-28 text-sm" />
          )}
          {tags && tags.length > 0 && <MultiSelect aria-label="标签" unit="个标签" placeholder="全部标签" options={tags} values={list("tag")} onChange={(v) => setList("tag", v)} className="h-10 w-auto! max-w-56 min-w-24 text-sm" />}
          {showType && <MultiSelect aria-label="题型" unit="种题型" placeholder="全部题型" options={TYPE_OPTIONS} values={list("types")} onChange={(v) => setList("types", v)} className="h-10 w-auto! max-w-56 min-w-24 text-sm" />}
          {showMastery && <MultiSelect aria-label="掌握程度" unit="种状态" placeholder="全部状态" options={MASTERY_OPTIONS} values={list("mastery")} onChange={(v) => setList("mastery", v)} className="h-10 w-auto! max-w-56 min-w-28 text-sm" />}
          {toggles}
          {sortSelect}
        <Segmented
          size="sm"
          aria-label="归档状态"
          className="ml-auto"
          value={status}
          onChange={(v) => update({ status: v === "active" ? null : v })}
          options={[
            { value: "active", label: "使用中" },
            { value: "archived", label: "已归档" },
          ]}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm text-ink-3 hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
            清除筛选
          </button>
        )}
        </div>
      )}
      {panel}
    </div>
  );
}
