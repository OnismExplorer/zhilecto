"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { SuggestInput } from "@/components/ui/combobox";
import { DateTimeField } from "@/components/ui/date-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { saveRoundAction } from "../actions";
import { MODE_LABEL, MODES, nextRoundName, OUTCOME_LABEL, ROUND_NAMES, ROUND_OUTCOMES, STAGE_LABEL, type Mode, type Round, type RoundOutcome } from "../stages";

/** 安排 / 编辑一轮面试. `at` is the round's time on the clock of the account's time zone. */
export function RoundDialog({ jobId, round, at = "", taken, onClose }: { jobId: string; round?: Round; at?: string; taken: string[]; onClose: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({
    name: round?.name ?? nextRoundName(taken),
    at,
    minutes: round?.minutes ?? 60,
    mode: round?.mode ?? ("online" as Mode),
    place: round?.place ?? "",
    note: round?.note ?? "",
    outcome: round?.outcome ?? ("pending" as RoundOutcome),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (next: Partial<typeof v>) => setV((x) => ({ ...x, ...next }));

  const save = () =>
    start(async () => {
      setErrors({});
      setMessage(null);
      const res = await callAction(() => saveRoundAction(jobId, round?.id ?? null, v));
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return setMessage(res.message);
      }
      toast({ tone: "success", title: round ? "已保存" : `已安排${v.name.trim()}`, description: res.data.stage ? `进度改为「${STAGE_LABEL[res.data.stage]}」` : undefined });
      onClose();
    });

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!pending}
      title={round ? "编辑面试" : "安排面试"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button variant="primary" loading={pending} disabled={!v.name.trim()} onClick={save}>
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="第几轮" htmlFor="round-name" required error={errors.name}>
            <SuggestInput id="round-name" value={v.name} maxLength={40} suggestions={ROUND_NAMES} placeholder="例如：一面" onChange={(name) => set({ name })} />
          </Field>
          <Field label="时长" htmlFor="round-minutes" error={errors.minutes}>
            <NumberField id="round-minutes" min={5} max={600} value={v.minutes} onChange={(minutes) => set({ minutes })} suffix="分钟" />
          </Field>
        </div>
        <Field label="时间" htmlFor="round-at" hint="还没定可以先空着。定了之后会进「今日」和日历，提前一天和一小时提醒。" error={errors.at}>
          <DateTimeField id="round-at" value={v.at} onChange={(value) => set({ at: value })} placeholder="选择时间，或输入“周五下午 3 点”" defaultTime={{ h: 14, m: 0 }} />
        </Field>
        <Field label="方式">
          <Segmented full aria-label="面试方式" value={v.mode} onChange={(mode) => set({ mode })} options={MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
        </Field>
        <Field label={v.mode === "onsite" ? "地址" : v.mode === "phone" ? "电话" : "会议或笔试链接"} htmlFor="round-place" error={errors.place}>
          <Input id="round-place" value={v.place} maxLength={500} showCount={false} onChange={(e) => set({ place: e.target.value })} />
        </Field>
        {round && (
          <Field label="结果">
            <Segmented full aria-label="面试结果" value={v.outcome} onChange={(outcome) => set({ outcome })} options={ROUND_OUTCOMES.map((o) => ({ value: o, label: OUTCOME_LABEL[o] }))} />
          </Field>
        )}
        <Field label="备注（可选）" htmlFor="round-note" error={errors.note}>
          <Textarea id="round-note" rows={2} maxLength={2000} value={v.note} placeholder="面试官、要带的东西、想问的问题……" onChange={(e) => set({ note: e.target.value })} />
        </Field>
        {message && <Alert tone="error">{message}</Alert>}
      </div>
    </Dialog>
  );
}
