"use client";

import { clsx } from "clsx";
import { ChevronRight, Eraser, FolderTree, Merge, Palette, Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { TaxonomyLabel } from "@/components/content/taxonomy-label";
import { Button } from "@/components/ui/button";
import { Checkbox, Segmented } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { ActionBar } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/field";
import { Menu } from "@/components/ui/menu";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { TAXONOMY_KIND_LABEL as KIND_LABEL, TOPIC_DEPTH_MAX, topicPathLabel, topicSubtreeIds, topicTree, type LabelColor } from "@/lib/taxonomy";
import { bulkTaxonomyAction, deleteUnusedTaxonomyAction } from "../actions";
import { useTaxonomyControls, type TaxonomyItem } from "./taxonomy-controls";
import { ColorPicker } from "./taxonomy-dialog";
import { SearchField } from "@/components/ui/search-field";

/**
 * All topics or tags: search, sort, create, per item edit / merge / delete, and several at once
 * (recolour, merge, move under a topic, delete) plus removing the unused ones. Topics show as a
 * tree that folds; names open the detail page.
 */
export function TaxonomyList({ kind, items }: { kind: "topic" | "tag"; items: TaxonomyItem[] }) {
  const label = KIND_LABEL[kind];
  const base = kind === "topic" ? "/manage/topics" : "/manage/tags";
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"name" | "count">("name");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<"color" | "merge" | "parent" | null>(null);
  const [pending, start] = useTransition();
  const controls = useTaxonomyControls({ kind, items });
  const tree = useMemo(() => topicTree(items.map((i) => ({ ...i, parentId: i.parentId ?? null }))), [items]);
  const childCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tree) if (t.parentId) m.set(t.parentId, (m.get(t.parentId) ?? 0) + 1);
    return m;
  }, [tree]);
  const asTree = kind === "topic" && !query.trim() && sort === "name";
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (asTree) {
      const hidden = new Set<string>();
      for (const t of tree) if (folded.has(t.id)) for (const d of topicSubtreeIds(tree, t.id).slice(1)) hidden.add(d);
      return tree.filter((t) => !hidden.has(t.id));
    }
    const list = tree.filter((i) => !q || i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q));
    if (sort === "count") list.sort((a, b) => b.questionCount + b.knowledgeCount - (a.questionCount + a.knowledgeCount));
    else list.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    return list;
  }, [tree, query, sort, asTree, folded]);
  // Pages of 10: in the tree, a page holds whole top-level topics with their subtopics.
  const [pager, setPager] = useState({ page: 1, size: 10 });
  const [lastView, setLastView] = useState(`${query}|${sort}`);
  if (lastView !== `${query}|${sort}`) {
    setLastView(`${query}|${sort}`);
    setPager((p) => ({ ...p, page: 1 }));
  }
  const groups = useMemo(() => {
    const out: (typeof shown)[] = [];
    for (const row of shown) {
      if (asTree && row.depth > 0 && out.length) out[out.length - 1].push(row);
      else out.push([row]);
    }
    return out;
  }, [shown, asTree]);
  const pages = Math.max(1, Math.ceil(groups.length / pager.size));
  const page = Math.min(pager.page, pages);
  const rows = groups.slice((page - 1) * pager.size, page * pager.size).flat();
  const unused = items.filter((i) => i.unused);
  const ids = [...selected].filter((id) => items.some((i) => i.id === id));
  const allShown = rows.length > 0 && rows.every((i) => selected.has(i.id));

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  function bulk(change: Record<string, unknown>, done: (n: number) => string) {
    start(async () => {
      const res = await callAction(() => bulkTaxonomyAction(kind, ids, change));
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      toast({ tone: "success", title: done(res.data.count) });
      setDialog(null);
      setSelected(new Set());
      router.refresh();
    });
  }

  async function removeSelected() {
    const chosen = items.filter((i) => selected.has(i.id));
    const q = chosen.reduce((n, i) => n + i.questionCount, 0);
    const k = chosen.reduce((n, i) => n + i.knowledgeCount, 0);
    const ok = await confirm({
      title: `删除 ${chosen.length} 个${label}？`,
      description: `${chosen.map((i) => `「${i.name}」`).slice(0, 6).join("")}${chosen.length > 6 ? " 等" : ""}。${q} 道题和 ${k} 条知识点会${kind === "topic" ? "变为未分类（子专题移到上一级）" : "移除这些标签"}，内容本身不会删除。`,
      confirmText: "删除",
      tone: "danger",
    });
    if (ok) bulk({ op: "delete" }, (n) => `已删除 ${n} 个${label}`);
  }

  async function cleanUp() {
    const ok = await confirm({
      title: `清理 ${unused.length} 个未使用的${label}？`,
      description: `${unused.map((i) => `「${i.name}」`).slice(0, 10).join("")}${unused.length > 10 ? ` 等 ${unused.length} 个` : ""}没有任何题目、知识点${kind === "topic" ? "、学习计划或子专题" : ""}在用（含已归档的内容），删除后不影响其他内容。`,
      confirmText: "清理",
      tone: "danger",
    });
    if (!ok) return;
    start(async () => {
      const res = await callAction(() => deleteUnusedTaxonomyAction(kind));
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      toast({ tone: "success", title: res.data.names.length ? `已清理 ${res.data.names.length} 个${label}` : `没有需要清理的${label}` });
      setSelected(new Set());
      router.refresh();
    });
  }

  return (
    <section aria-label={`${label}列表`}>
      <div className="flex flex-wrap items-center gap-2">
        <SearchField value={query} onValueChange={setQuery} placeholder={`搜索${label}名称或说明`} aria-label={`搜索${label}`} className="min-w-0 flex-1 basis-56" inputClassName="h-10 text-sm" />
        <Segmented size="sm" aria-label="排序" value={sort} onChange={setSort} options={[{ value: "name", label: kind === "topic" ? "层级" : "名称" }, { value: "count", label: "使用量" }]} />
        {unused.length > 0 && (
          <Button variant="danger-ghost" size="sm" onClick={() => void cleanUp()} disabled={pending} title={`删除没有任何内容在用的${label}`}>
            <Eraser className="size-4" aria-hidden="true" />
            清理未使用 <span className="tabular">{unused.length}</span>
          </Button>
        )}
        <Button variant="primary" size="sm" onClick={() => controls.create()}>
          <Plus className="size-4" aria-hidden="true" />
          新建{label}
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-line-strong px-4 py-10 text-center text-sm text-ink-3">
          还没有{label}。编辑题目或知识点时填写{label}会自动创建，也可以在这里新建。
        </p>
      ) : shown.length === 0 ? (
        <p className="mt-6 text-center text-sm text-ink-3">没有匹配的{label}</p>
      ) : (
        <>
          <div className="mt-4 mb-2 flex items-center gap-3 px-4 text-xs text-ink-3">
            <Checkbox
              size="sm"
              checked={allShown}
              indeterminate={!allShown && rows.some((i) => selected.has(i.id))}
              onChange={(on) => setSelected(on ? new Set([...selected, ...rows.map((i) => i.id)]) : new Set([...selected].filter((id) => !rows.some((i) => i.id === id))))}
              aria-label={`全选本页的${label}`}
            />
            <span>{asTree ? `共 ${items.length} 个${childCount.size ? "，点击箭头折叠子专题" : ""}` : `匹配 ${shown.length} / ${items.length} 个`}</span>
          </div>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {rows.map((it) => {
              const kids = childCount.get(it.id) ?? 0;
              const isFolded = folded.has(it.id);
              return (
                <li key={it.id} className={clsx("flex items-center gap-3 py-3 pr-4 transition-colors", selected.has(it.id) && "bg-pine-soft/40")} style={{ paddingLeft: `${16 + (asTree ? it.depth * 22 : 0)}px` }}>
                  <Checkbox size="sm" checked={selected.has(it.id)} onChange={() => toggle(it.id)} aria-label={`选择 ${it.name}`} />
                  {asTree && (
                    <button
                      type="button"
                      onClick={() => setFolded((f) => (f.has(it.id) ? new Set([...f].filter((x) => x !== it.id)) : new Set([...f, it.id])))}
                      disabled={!kids}
                      aria-expanded={kids ? !isFolded : undefined}
                      aria-label={kids ? `${isFolded ? "展开" : "折叠"} ${it.name} 的子专题` : undefined}
                      className={clsx("-mx-1 flex size-6 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-wash-2 hover:text-ink", !kids && "invisible")}
                    >
                      <ChevronRight className={clsx("size-4 transition-transform duration-200", !isFolded && "rotate-90")} aria-hidden="true" />
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <Link href={`${base}/${it.id}`} className="inline-flex max-w-full" aria-label={`${it.name}：查看详情`}>
                        <TaxonomyLabel kind={kind} name={it.name} color={it.color} className="hover:opacity-80" />
                      </Link>
                      {!asTree && it.depth > 0 && <span className="truncate text-xs text-ink-3">{topicPathLabel(it.path.slice(0, -1))}</span>}
                      {asTree && kids > 0 && isFolded && <span className="text-xs text-ink-3">{kids} 个子专题</span>}
                      {it.unused && <span className="shrink-0 whitespace-nowrap rounded-md bg-paper-2 px-1.5 py-0.5 text-2xs text-ink-3">未使用</span>}
                    </div>
                    {it.description && <p className="mt-1 line-clamp-1 text-meta text-ink-3">{it.description}</p>}
                  </div>
                  <span className="tabular hidden shrink-0 text-xs text-ink-3 sm:inline">
                    <Link href={`/questions?${kind}=${it.id}`} className="hover:text-pine">
                      {it.questionCount} 题
                    </Link>
                    {" · "}
                    <Link href={`/knowledge?${kind}=${it.id}`} className="hover:text-pine">
                      {it.knowledgeCount} 知识
                    </Link>
                  </span>
                  <Button size="sm" variant="ghost" aria-label={`编辑 ${it.name}`} title="编辑名称、颜色和说明" onClick={() => controls.edit(it)} className="w-9 px-0!">
                    <Pencil className="size-4" aria-hidden="true" />
                  </Button>
                  <Menu
                    label={`${it.name} 的更多操作`}
                    items={[
                      ...(kind === "topic" && it.depth < TOPIC_DEPTH_MAX - 1 ? [{ label: "新建子专题", icon: <FolderTree />, onSelect: () => controls.create(it.id) }] : []),
                      { label: "合并到…", icon: <Merge />, onSelect: () => controls.merge(it), disabled: items.length < 2 },
                      { label: "删除", icon: <Trash2 />, tone: "danger" as const, onSelect: () => void controls.remove(it) },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
          <Pagination
            className="mt-4"
            page={page}
            total={groups.length}
            pageSize={pager.size}
            unit="个"
            onChange={(p, size) => setPager({ page: p, size })}
          />
        </>
      )}

      {ids.length > 0 && (
        <ActionBar
          className="mt-4"
          summary={
            <span className="flex items-center gap-2">
              <span>
                已选 <span className="tabular font-semibold text-ink">{ids.length}</span> 个{label}
              </span>
              <button type="button" onClick={() => setSelected(new Set())} className="zl-press rounded-md p-1 text-ink-3 hover:text-ink" aria-label="取消选择">
                <X className="size-4" aria-hidden="true" />
              </button>
            </span>
          }
        >
          <Button size="sm" variant="secondary" onClick={() => setDialog("color")} disabled={pending}>
            <Palette className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">改颜色</span>
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setDialog("merge")} disabled={pending || items.length < 2}>
            <Merge className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">合并</span>
          </Button>
          {kind === "topic" && (
            <Button size="sm" variant="secondary" onClick={() => setDialog("parent")} disabled={pending}>
              <FolderTree className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">移动到</span>
            </Button>
          )}
          <Button size="sm" variant="danger" onClick={() => void removeSelected()} disabled={pending} aria-label={`删除所选${label}`}>
            <Trash2 className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">删除</span>
          </Button>
        </ActionBar>
      )}

      <BulkColorDialog open={dialog === "color"} count={ids.length} label={label} busy={pending} onClose={() => setDialog(null)} onSave={(color) => bulk({ op: "color", color }, (n) => `已修改 ${n} 个${label}的颜色`)} />
      <BulkMergeDialog
        key={`merge-${dialog === "merge"}`}
        open={dialog === "merge"}
        label={label}
        items={tree}
        chosen={ids}
        busy={pending}
        onClose={() => setDialog(null)}
        onMerge={(targetId) => bulk({ op: "merge", targetId }, (n) => `已把 ${n} 个${label}合并到「${items.find((i) => i.id === targetId)?.name ?? ""}」`)}
      />
      {kind === "topic" && (
        <BulkParentDialog
          key={`parent-${dialog === "parent"}`}
          open={dialog === "parent"}
          items={tree}
          chosen={ids}
          busy={pending}
          onClose={() => setDialog(null)}
          onMove={(parentId) => bulk({ op: "parent", parentId }, (n) => (parentId ? `已把 ${n} 个专题移到「${items.find((i) => i.id === parentId)?.name ?? ""}」下` : `已把 ${n} 个专题移到顶层`))}
        />
      )}
      {controls.dialogs}
    </section>
  );
}

function BulkColorDialog({ open, count, label, busy, onClose, onSave }: { open: boolean; count: number; label: string; busy: boolean; onClose: () => void; onSave: (c: LabelColor | null) => void }) {
  const [color, setColor] = useState<LabelColor | null>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={`修改 ${count} 个${label}的颜色`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" loading={busy} onClick={() => onSave(color)}>
            应用
          </Button>
        </>
      }
    >
      <ColorPicker value={color} onChange={setColor} />
    </Dialog>
  );
}

type TreeRow = TaxonomyItem & { depth: number; path: string[] };

function BulkMergeDialog({ open, label, items, chosen, busy, onClose, onMerge }: { open: boolean; label: string; items: TreeRow[]; chosen: string[]; busy: boolean; onClose: () => void; onMerge: (targetId: string) => void }) {
  const [target, setTarget] = useState(chosen[0] ?? items[0]?.id ?? "");
  const t = items.find((i) => i.id === target);
  const sources = items.filter((i) => chosen.includes(i.id) && i.id !== target);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`合并 ${chosen.length} 个${label}`}
      description={`所选${label}下的题目和知识点会改为目标${label}，然后删除它们（颜色和说明不保留）。`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" loading={busy} disabled={!t || !sources.length} onClick={() => onMerge(target)}>
            合并 {sources.length} 个到「{t?.name}」
          </Button>
        </>
      }
    >
      <Field label={`合并到`} htmlFor="bulk-merge-target" hint={`可以选所选中的一个，也可以选其他${label}。`}>
        <Select id="bulk-merge-target" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={`合并到的${label}`}>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {topicPathLabel(i.path)}（{i.questionCount} 题 · {i.knowledgeCount} 知识）{chosen.includes(i.id) ? " · 已选" : ""}
            </option>
          ))}
        </Select>
      </Field>
      {sources.length > 0 && (
        <p className="mt-3 text-sm text-ink-3">
          将删除：{sources.map((s) => `「${s.name}」`).slice(0, 8).join("")}
          {sources.length > 8 ? ` 等 ${sources.length} 个` : ""}
        </p>
      )}
    </Dialog>
  );
}

function BulkParentDialog({ open, items, chosen, busy, onClose, onMove }: { open: boolean; items: TreeRow[]; chosen: string[]; busy: boolean; onClose: () => void; onMove: (parentId: string | null) => void }) {
  const blocked = new Set(chosen.flatMap((id) => topicSubtreeIds(items.map((i) => ({ ...i, parentId: i.parentId ?? null })), id)));
  const options = items.filter((i) => !blocked.has(i.id) && i.depth < TOPIC_DEPTH_MAX - 1);
  const [parent, setParent] = useState("");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={`移动 ${chosen.length} 个专题`}
      description="子专题会一起移动。按上级专题筛选、练习时包含它的子专题。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" loading={busy} onClick={() => onMove(parent || null)}>
            移动
          </Button>
        </>
      }
    >
      <Field label="移动到" htmlFor="bulk-parent">
        <Select id="bulk-parent" clearable value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">顶层（无上级专题）</option>
          {options.map((i) => (
            <option key={i.id} value={i.id}>
              {"　".repeat(i.depth)}
              {i.name}
            </option>
          ))}
        </Select>
      </Field>
    </Dialog>
  );
}
