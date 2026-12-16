"use client";

import { useState } from "react";
import { ColorPicker, rememberColor } from "@/components/ui/color-picker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { TAXONOMY_DESCRIPTION_MAX, TAXONOMY_KIND_LABEL as KIND_LABEL, TOPIC_DEPTH_MAX, topicSubtreeIds, topicTree, type LabelColor } from "@/lib/taxonomy";
import { LIMITS } from "@/lib/validation/limits";

export type TaxonomyValues = { name: string; color: LabelColor | null; description: string; parentId?: string | null };

/** Name, colour and description of a topic or tag. The parent mounts it afresh for each opening. */
export function TaxonomyDialog({
  open,
  kind,
  initial,
  title,
  busy,
  error,
  onClose,
  onSave,
  topics = [],
  self = null,
}: {
  open: boolean;
  kind: "topic" | "tag";
  /** Topics: every topic, for choosing the parent. */
  topics?: { id: string; name: string; parentId?: string | null }[];
  /** The topic being edited (it and its subtopics cannot become its parent). */
  self?: string | null;
  initial: TaxonomyValues;
  title: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (v: TaxonomyValues) => void;
}) {
  const [v, setV] = useState(initial);
  const save = () => {
    if (v.color) rememberColor(v.color);
    onSave({ ...v, name: v.name.trim(), description: v.description.trim() });
  };
  const max = kind === "topic" ? LIMITS.topicNameMax : LIMITS.tagNameMax;
  const tree = topicTree(topics.map((t) => ({ ...t, parentId: t.parentId ?? null })));
  const blocked = new Set(self ? topicSubtreeIds(tree, self) : []);
  // A parent at the deepest level cannot take children.
  const parents = tree.filter((t) => !blocked.has(t.id) && t.depth < TOPIC_DEPTH_MAX - 1);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" loading={busy} disabled={!v.name.trim()} onClick={() => save()}>
            保存
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (v.name.trim()) save();
        }}
      >
        <Field label="名称" htmlFor="taxonomy-name" hint={initial.name ? `改成已有${KIND_LABEL[kind]}的名称可以合并两者。` : undefined}>
          <Input id="taxonomy-name" value={v.name} maxLength={max} autoFocus onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        {kind === "topic" && topics.length > 0 && (
          <Field label="上级专题" htmlFor="taxonomy-parent" hint={`可以嵌套 ${TOPIC_DEPTH_MAX} 层，例如 前端 › React › Hooks。按上级专题筛选时包含它的子专题。`}>
            <Select id="taxonomy-parent" clearable value={v.parentId ?? ""} onChange={(e) => setV({ ...v, parentId: e.target.value || null })}>
              <option value="">无（顶层专题）</option>
              {parents.map((t) => (
                <option key={t.id} value={t.id}>
                  {"\u3000".repeat(t.depth)}
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="颜色" hint="拖动色轮、输入 HEX / RGB，或从精选色中挑一个">
          <ColorPicker value={v.color} onChange={(color) => setV({ ...v, color })} name={v.name.trim() || KIND_LABEL[kind]} />
        </Field>
        <Field label="说明（可选）" htmlFor="taxonomy-description" hint="显示在管理页和详情页，例如范围、复习重点或参考资料。">
          <Textarea id="taxonomy-description" rows={3} maxLength={TAXONOMY_DESCRIPTION_MAX} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        </Field>
        {error && (
          <Alert tone="error" title="没有保存">
            {error}
          </Alert>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export { ColorPicker };
