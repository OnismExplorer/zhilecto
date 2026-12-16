"use client";

import { FolderTree, Merge, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Menu } from "@/components/ui/menu";
import { useTaxonomyControls, type TaxonomyItem } from "./taxonomy-controls";

/** Edit / merge / delete on a topic's or tag's own page; after merging or deleting, back to the list. */
export function TaxonomyDetailActions({ kind, item, items, canNest = false }: { kind: "topic" | "tag"; item: TaxonomyItem; items: TaxonomyItem[]; canNest?: boolean }) {
  const router = useRouter();
  const controls = useTaxonomyControls({ kind, items, onCreated: (id) => router.push(`/manage/topics/${id}`), onDeleted: () => router.push(kind === "topic" ? "/manage/topics" : "/manage/tags") });
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => controls.edit(item)}>
        <Pencil className="size-4" aria-hidden="true" />
        编辑
      </Button>
      <Menu
        label="更多操作"
        items={[
          ...(canNest ? [{ label: "新建子专题", icon: <FolderTree />, onSelect: () => controls.create(item.id) }] : []),
          { label: "合并到…", icon: <Merge />, onSelect: () => controls.merge(item), disabled: items.length < 2 },
          { label: "删除", icon: <Trash2 />, tone: "danger", onSelect: () => void controls.remove(item) },
        ]}
      />
      {controls.dialogs}
    </>
  );
}
