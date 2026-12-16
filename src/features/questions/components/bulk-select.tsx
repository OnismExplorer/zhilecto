"use client";

import { Archive, ArchiveRestore, FolderInput, Star, StarOff, Tags, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useState, useTransition, type ReactNode } from "react";
import { TagInput } from "@/components/forms/tag-input";
import { Button } from "@/components/ui/button";
import { Checkbox, Segmented } from "@/components/ui/choice";
import { SuggestInput } from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/dialog";
import { ActionBar } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Menu } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { bulkQuestionsAction } from "../actions";

type Ctx = { ids: string[]; selected: Set<string>; toggle: (id: string, on: boolean) => void; setAll: (on: boolean) => void; clear: () => void };
const SelectionCtx = createContext<Ctx | null>(null);
const useSelection = () => useContext(SelectionCtx)!;

/** Selection of questions on the current page, for batch actions. */
export function SelectionProvider({ ids, children }: { ids: string[]; children: ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const value = useMemo<Ctx>(
    () => ({
      ids,
      selected,
      toggle: (id, on) =>
        setSelected((s) => {
          const n = new Set(s);
          if (on) n.add(id);
          else n.delete(id);
          return n;
        }),
      setAll: (on) => setSelected(on ? new Set(ids) : new Set()),
      clear: () => setSelected(new Set()),
    }),
    [ids, selected],
  );
  return <SelectionCtx.Provider value={value}>{children}</SelectionCtx.Provider>;
}

export function RowCheck({ id, label }: { id: string; label: string }) {
  const s = useSelection();
  return <Checkbox checked={s.selected.has(id)} onChange={(on) => s.toggle(id, on)} aria-label={`选择：${label}`} />;
}

export function SelectAllCheck() {
  const s = useSelection();
  const all = s.ids.length > 0 && s.ids.every((i) => s.selected.has(i));
  return (
    <Checkbox
      size="sm"
      checked={all}
      indeterminate={!all && s.selected.size > 0}
      onChange={(on) => s.setAll(on)}
      label={<span className="text-xs text-ink-3">{s.selected.size ? `已选 ${s.selected.size} 道` : `选择本页 ${s.ids.length} 道`}</span>}
    />
  );
}

/** Appears while something is selected: practise, re-file, tag, star or archive in one go. */
export function BulkBar({ archivedView, topics, tags }: { archivedView: boolean; topics: string[]; tags: string[] }) {
  const s = useSelection();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<"topic" | "tags" | null>(null);
  const [topic, setTopic] = useState("");
  const [tagList, setTagList] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<"addTags" | "removeTags">("addTags");
  if (!s.selected.size) return null;
  const ids = [...s.selected];
  const run = (change: Record<string, unknown>, done: string) =>
    start(async () => {
      const res = await callAction(() => bulkQuestionsAction({ ids, change }));
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      toast({ tone: "success", title: `${done} ${res.data.changed} 道` });
      setDialog(null);
      s.clear();
      router.refresh();
    });
  return (
    <>
      <ActionBar
        summary={
          <span className="flex items-center gap-2">
            <span>
              已选 <span className="tabular font-semibold text-ink">{ids.length}</span> 道
            </span>
            <button type="button" onClick={s.clear} className="zl-press rounded-md p-1 text-ink-3 hover:text-ink" aria-label="取消选择">
              <X className="size-4" aria-hidden="true" />
            </button>
          </span>
        }
      >
        {!archivedView && <PracticeTheseButton questionIds={ids} label="练习" size="sm" variant="primary" />}
        <Button size="sm" variant="secondary" onClick={() => setDialog("topic")} disabled={pending}>
          <FolderInput className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">改专题</span>
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setDialog("tags")} disabled={pending}>
          <Tags className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">标签</span>
        </Button>
        <Menu
          label="更多批量操作"
          items={[
            { label: "收藏", icon: <Star />, onSelect: () => run({ op: "star" }, "已收藏") },
            { label: "取消收藏", icon: <StarOff />, onSelect: () => run({ op: "unstar" }, "已取消收藏") },
            archivedView
              ? { label: "恢复", icon: <ArchiveRestore />, onSelect: () => run({ op: "unarchive" }, "已恢复") }
              : { label: "归档", icon: <Archive />, tone: "danger" as const, onSelect: () => run({ op: "archive" }, "已归档") },
          ]}
        />
      </ActionBar>
      <Dialog
        open={dialog === "topic"}
        onClose={() => setDialog(null)}
        size="sm"
        title={`修改 ${ids.length} 道题的专题`}
        footer={
          <Button variant="primary" loading={pending} onClick={() => run({ op: "topic", topic }, "已修改专题")}>
            确定
          </Button>
        }
      >
        <Field label="专题" htmlFor="bulk-topic" hint="留空为“未分类”；输入新名称会自动创建。">
          <SuggestInput id="bulk-topic" value={topic} onChange={setTopic} suggestions={topics} maxLength={50} />
        </Field>
      </Dialog>
      <Dialog
        open={dialog === "tags"}
        onClose={() => setDialog(null)}
        size="sm"
        title={`${ids.length} 道题的标签`}
        footer={
          <Button variant={tagMode === "removeTags" ? "destructive" : "primary"} loading={pending} disabled={!tagList.length} onClick={() => run({ op: tagMode, tags: tagList }, tagMode === "addTags" ? "已添加标签到" : "已移除标签自")}>
            {tagMode === "addTags" ? "添加" : "移除"}
          </Button>
        }
      >
        <div className="space-y-4">
          <Segmented full value={tagMode} onChange={setTagMode} options={[{ value: "addTags", label: "添加标签" }, { value: "removeTags", label: "移除标签" }]} />
          <TagInput id="bulk-tags" value={tagList} onChange={setTagList} suggestions={tags} />
        </div>
      </Dialog>
    </>
  );
}
