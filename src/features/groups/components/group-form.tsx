"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { callAction } from "@/lib/result";
import { createGroupAction, updateGroupAction } from "../actions";

/** New group, or (for its owner) the name and the weekly target. */
export function GroupForm({ group }: { group?: { id: string; name: string; weeklyTarget: number } }) {
  const router = useRouter();
  const [name, setName] = useState(group?.name ?? "");
  const [weeklyTarget, setTarget] = useState(group?.weeklyTarget ?? 30);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const prefix = group ? `group-${group.id}` : "group-new";
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setSaved(false);
        start(async () => {
          const input = { name, weeklyTarget };
          if (group) {
            const res = await callAction(() => updateGroupAction(group.id, input));
            if (!res.ok) return setError(res.message);
            setSaved(true);
            router.refresh();
          } else {
            const res = await callAction(() => createGroupAction(input));
            if (res.ok) router.push(`/groups/${res.data.id}`);
            else setError(res.message);
          }
        });
      }}
    >
      <Field label="小组名称" htmlFor={`${prefix}-name`}>
        <Input id={`${prefix}-name`} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="例如：秋招互助小队" required />
      </Field>
      <Field label="每人每周目标" htmlFor={`${prefix}-target`} hint="一起完成「每人目标 × 在学人数」次学习（复习、知识卡片、考试作答都算）。">
        <NumberField id={`${prefix}-target`} value={weeklyTarget} onChange={setTarget} min={5} max={500} step={5} suffix="次" />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      {saved && <Alert tone="success">已保存。</Alert>}
      <Button type="submit" variant={group ? "secondary" : "primary"} loading={pending}>
        {group ? "保存" : "创建小组"}
      </Button>
    </form>
  );
}
