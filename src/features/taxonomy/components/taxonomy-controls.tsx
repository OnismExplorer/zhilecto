"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import type { LabelColor } from "@/lib/taxonomy";
import { callAction } from "@/lib/result";
import { createTaxonomyAction, deleteTaxonomyAction, mergeTaxonomyAction, updateTaxonomyAction } from "../actions";
import { TAXONOMY_KIND_LABEL as KIND_LABEL } from "@/lib/taxonomy";
import { TaxonomyDialog, type TaxonomyValues } from "./taxonomy-dialog";

export type TaxonomyItem = {
  id: string;
  name: string;
  color: LabelColor | null;
  description: string;
  questionCount: number;
  knowledgeCount: number;
  /** Topics: the parent topic. */
  parentId?: string | null;
  /** Nothing refers to it (see the taxonomy service). */
  unused?: boolean;
};

type Editing = { mode: "create"; parentId?: string | null } | { mode: "edit"; item: TaxonomyItem };

/**
 * Create, edit (name, colour, description), merge and delete for topics or tags, with their
 * dialogs. Renaming onto an existing name offers to merge into it. `onDeleted` runs after a delete
 * (the detail page goes back to the list).
 */
export function useTaxonomyControls({ kind, items, onCreated, onDeleted }: { kind: "topic" | "tag"; items: TaxonomyItem[]; onCreated?: (id: string) => void; onDeleted?: () => void }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const label = KIND_LABEL[kind];
  const [editing, setEditing] = useState<Editing | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [seq, setSeq] = useState(0);
  const [merging, setMerging] = useState<TaxonomyItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const open = (e: Editing) => (setEditing(e), setError(null), setSeq((n) => n + 1), setEditOpen(true));

  async function merge(source: TaxonomyItem, target: TaxonomyItem) {
    const ok = await confirm({
      title: `合并到「${target.name}」？`,
      description: `「${source.name}」的 ${source.questionCount} 道题和 ${source.knowledgeCount} 条知识点将改为「${target.name}」，然后删除「${source.name}」（它的颜色和说明不保留）。`,
      confirmText: "合并",
      tone: "danger",
    });
    if (!ok) return false;
    const res = await callAction(() => mergeTaxonomyAction(kind, source.id, target.id));
    if (!res.ok) return void toast({ tone: "error", title: res.message }), false;
    toast({ tone: "success", title: `已合并到「${target.name}」` });
    if (onDeleted) onDeleted();
    else router.refresh();
    return true;
  }

  function save(v: TaxonomyValues) {
    if (!editing) return;
    setError(null);
    start(async () => {
      if (editing.mode === "create") {
        const res = await callAction(() => createTaxonomyAction(kind, kind === "topic" ? v : { ...v, parentId: undefined }));
        if (!res.ok) return setError(res.fieldErrors ? Object.values(res.fieldErrors)[0] : res.message);
        setEditOpen(false);
        toast({ tone: "success", title: `已新建${label}「${v.name}」` });
        if (onCreated) onCreated(res.data.id);
        else router.refresh();
        return;
      }
      const source = editing.item;
      const res = await callAction(() => updateTaxonomyAction(kind, source.id, kind === "topic" ? v : { ...v, parentId: undefined }));
      if (res.ok) {
        setEditOpen(false);
        toast({ tone: "success", title: `已保存${label}「${v.name}」` });
        return router.refresh();
      }
      const target = res.code === "CONFLICT" ? items.find((i) => i.id === res.existingId) : undefined;
      if (!target) return setError(res.fieldErrors ? Object.values(res.fieldErrors)[0] : res.message);
      setEditOpen(false);
      await merge(source, target);
    });
  }

  async function remove(item: TaxonomyItem) {
    const ok = await confirm({
      title: `删除${label}「${item.name}」？`,
      description:
        kind === "topic"
          ? `${item.questionCount} 道题和 ${item.knowledgeCount} 条知识点会变为未分类，内容本身不会删除。`
          : `${item.questionCount} 道题和 ${item.knowledgeCount} 条知识点会移除这个标签，内容本身不会删除。`,
      confirmText: "删除",
      tone: "danger",
    });
    if (!ok) return;
    const res = await callAction(() => deleteTaxonomyAction(kind, item.id));
    if (!res.ok) return void toast({ tone: "error", title: res.message });
    toast({ tone: "success", title: `已删除${label}「${item.name}」` });
    if (onDeleted) onDeleted();
    else router.refresh();
  }

  const dialogs: ReactNode = (
    <>
      <TaxonomyDialog
        key={`edit-${seq}`}
        open={editOpen}
        kind={kind}
        title={editing?.mode === "edit" ? `编辑${label}` : `新建${label}`}
        initial={
          editing?.mode === "edit"
            ? { name: editing.item.name, color: editing.item.color, description: editing.item.description, parentId: editing.item.parentId ?? null }
            : { name: "", color: null, description: "", parentId: editing?.parentId ?? null }
        }
        self={editing?.mode === "edit" ? editing.item.id : null}
        topics={kind === "topic" ? items : []}
        busy={busy}
        error={error}
        onClose={() => setEditOpen(false)}
        onSave={save}
      />
      <MergeDialog
        key={`merge-${merging?.id ?? ""}`}
        kind={kind}
        source={merging}
        targets={items.filter((i) => i.id !== merging?.id)}
        onClose={() => setMerging(null)}
        onMerge={async (target) => {
          if (merging && (await merge(merging, target))) setMerging(null);
        }}
      />
    </>
  );

  return { create: (parentId?: string | null) => open({ mode: "create", parentId }), edit: (item: TaxonomyItem) => open({ mode: "edit", item }), merge: setMerging, remove, dialogs };
}

function MergeDialog({ kind, source, targets, onClose, onMerge }: { kind: "topic" | "tag"; source: TaxonomyItem | null; targets: TaxonomyItem[]; onClose: () => void; onMerge: (t: TaxonomyItem) => void }) {
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const label = KIND_LABEL[kind];
  const chosen = targets.find((t) => t.id === target);
  return (
    <Dialog
      open={!!source}
      onClose={onClose}
      title={`合并${label}「${source?.name ?? ""}」`}
      description={`「${source?.name ?? ""}」下的题目和知识点会改为所选${label}，然后删除「${source?.name ?? ""}」。`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" disabled={!chosen} onClick={() => chosen && onMerge(chosen)}>
            下一步
          </Button>
        </>
      }
    >
      <Field label={`合并到`} htmlFor="merge-target">
        <Select id="merge-target" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={`合并到的${label}`}>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}（{t.questionCount} 题 · {t.knowledgeCount} 知识）
            </option>
          ))}
        </Select>
      </Field>
    </Dialog>
  );
}
