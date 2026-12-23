"use client";

import { Archive, ArchiveRestore, FolderInput, Merge, Star, StarOff, Tags, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useSelection } from "@/components/content/selection";
import { TagInput } from "@/components/forms/tag-input";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { SuggestInput } from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/dialog";
import { ActionBar } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Menu } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { useTrash } from "@/features/trash/components/use-trash";
import { TRASH_NOUN, type TrashKind } from "@/lib/trash";
import { bulkAction } from "../actions";

/** Appears while something is selected: practise (questions), re-file, tag, star, archive or delete in one go. */
export function BulkBar({ kind, archivedView, topics, tags }: { kind: TrashKind; archivedView: boolean; topics: string[]; tags: string[] }) {
  const { unit: noun } = TRASH_NOUN[kind];
  const unit = noun.slice(0, 1);
  const s = useSelection();
  const router = useRouter();
  const toast = useToast();
  const { trash } = useTrash();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<"topic" | "tags" | null>(null);
  const [topic, setTopic] = useState("");
  const [tagList, setTagList] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<"addTags" | "removeTags">("addTags");
  if (!s.selected.size) return null;
  const ids = [...s.selected];
  const run = (change: Record<string, unknown>, done: string) =>
    start(async () => {
      const res = await callAction(() => bulkAction({ kind, ids, change }));
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      toast({ tone: "success", title: `${done} ${res.data.changed} ${unit}` });
      setDialog(null);
      s.clear();
      router.refresh();
    });
  return (
    <>
      <ActionBar
        className="mt-3"
        summary={
          <span className="flex items-center gap-2">
            <span>
              已选 <span className="tabular font-semibold text-ink">{ids.length}</span> {unit}
            </span>
            <button type="button" onClick={s.clear} className="zl-press rounded-md p-1 text-ink-3 hover:text-ink" aria-label="取消选择">
              <X className="size-4" aria-hidden="true" />
            </button>
          </span>
        }
      >
        {kind === "question" && !archivedView && <PracticeTheseButton questionIds={ids} label="练习" size="sm" variant="primary" />}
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
              : { label: "归档", icon: <Archive />, onSelect: () => run({ op: "archive" }, "已归档") },
            ...(kind === "question" && ids.length >= 2 && ids.length <= 12
              ? [{ label: "合并", hint: "合并成一道题", icon: <Merge />, onSelect: () => router.push(`/manage/duplicates?ids=${ids.join(",")}`) }]
              : []),
            { label: "删除", hint: "移到回收站", icon: <Trash2 />, tone: "danger" as const, onSelect: () => trash(kind, ids, () => (s.clear(), router.refresh())) },
          ]}
        />
      </ActionBar>
      <Dialog
        open={dialog === "topic"}
        onClose={() => setDialog(null)}
        size="sm"
        title={`修改 ${ids.length} ${noun}的专题`}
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
        title={`${ids.length} ${noun}的标签`}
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
