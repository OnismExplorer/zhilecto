"use client";

import { DateField } from "@/components/ui/date-field";
import { NumberField } from "@/components/ui/number-field";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, Input, Textarea } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { createPlanAction, updatePlanAction } from "../actions";
import { TaxonomyMultiPicker } from "@/components/content/taxonomy-picker";
import type { LabelColor } from "@/lib/taxonomy";

type Values = { name: string; targetRole: string; targetDate: string; dailyGoal: string; notes: string; topicIds: string[] };

export function PlanForm({
  topics,
  initial,
  planId,
  version,
  onDone,
}: {
  topics: { id: string; name: string; questionCount: number; color?: LabelColor | null }[];
  initial?: Partial<Values>;
  planId?: string;
  version?: number;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [v, setV] = useState<Values>({ name: "", targetRole: "", targetDate: "", dailyGoal: "10", notes: "", topicIds: [], ...initial });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        setMsg(null);
        start(async () => {
          const res = await callAction<{ id?: string; version?: number }>(() =>
            planId ? updatePlanAction(planId, version ?? 1, v) : createPlanAction(v),
          );
          if (!res.ok) {
            setErrors(res.fieldErrors ?? {});
            return setMsg(res.message);
          }
          if (!planId && res.data.id) router.push(`/plans/${res.data.id}`);
          else router.refresh();
          onDone?.();
        });
      }}
    >
      <div className="grid gap-4 @lg:grid-cols-2">
        <Field label="计划名称" htmlFor="plan-name" required error={errors.name}>
          <Input id="plan-name" value={v.name} maxLength={60} placeholder="例如：秋招前端冲刺" onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="目标岗位（可选）" htmlFor="plan-role" error={errors.targetRole}>
          <Input id="plan-role" value={v.targetRole} maxLength={60} placeholder="例如：前端开发工程师" onChange={(e) => setV({ ...v, targetRole: e.target.value })} />
        </Field>
        <Field label="目标日期（可选）" htmlFor="plan-date" hint="面试或截止日期。30 天以内会开启面试冲刺：按面试那天的预计记忆安排每天的题；面试过后会请你复盘，把被问到的题存进题库" error={errors.targetDate}>
          <DateField id="plan-date" value={v.targetDate} onChange={(d) => setV({ ...v, targetDate: d })} />
        </Field>
        <Field label="每日自评目标（道）" htmlFor="plan-goal" error={errors.dailyGoal}>
          <NumberField id="plan-goal" min={1} max={100} value={Number(v.dailyGoal)} onChange={(n) => setV({ ...v, dailyGoal: String(n) })} suffix="道" />
        </Field>
      </div>
      <div>
        {topics.length === 0 ? (
          <>
            <div className="mb-2 text-sm font-medium">包含的专题</div>
            <p className="text-sm text-ink-3">还没有专题。先在题目中填写专题，或到「管理」页整理分类</p>
          </>
        ) : (
          <TaxonomyMultiPicker
            label="包含的专题"
            kind="专题"
            options={topics.map((t) => ({ id: t.id, name: t.name, color: t.color, count: t.questionCount }))}
            value={v.topicIds}
            onChange={(topicIds) => setV({ ...v, topicIds })}
            emptyText="至少选择一个专题"
            hint="选中上级专题时，计划也包含它的子专题"
          />
        )}
        {errors.topicIds && <FieldError>{errors.topicIds}</FieldError>}
      </div>
      <Field label="备注（可选）" htmlFor="plan-notes" error={errors.notes}>
        <Textarea id="plan-notes" rows={3} maxLength={2000} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
      </Field>
      {msg && <Alert tone="error">{msg}</Alert>}
      <Button type="submit" variant="primary" loading={pending}>
        {planId ? "保存计划" : "创建计划"}
      </Button>
    </form>
  );
}
