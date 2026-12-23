"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { saveBackupAlertAction } from "../actions";

const LABELS: [number, string][] = [
  [24, "超过 24 小时"],
  [48, "超过 48 小时"],
  [72, "超过 3 天"],
  [168, "超过 7 天"],
  [744, "超过 31 天"],
  [0, "不提醒"],
];

/** When to email about missing backups; saved as soon as it is chosen. */
export function BackupAlertForm({ hours, canEdit, mail }: { hours: number; canEdit: boolean; mail: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(hours);
  const [pending, start] = useTransition();
  return (
    <Field
      label="没有新备份时发邮件提醒"
      htmlFor="backup-alert"
      hint={mail ? "发给能查看系统状态的管理员，恢复前每天一次；备份失败时也会提醒。" : "需要先配置发信邮箱，目前只在这个页面和概览里提示。"}
    >
      <Select
        id="backup-alert"
        className="sm:max-w-56"
        value={String(value)}
        disabled={!canEdit || pending}
        onChange={(e) => {
          const next = Number(e.target.value);
          const before = value;
          setValue(next);
          start(async () => {
            const res = await callAction(() => saveBackupAlertAction(next));
            if (!res.ok) {
              setValue(before);
              return void toast({ tone: "error", title: "没有保存", description: res.message });
            }
            toast({ tone: "success", title: next ? "已更新提醒时间" : "已关闭备份提醒" });
            router.refresh();
          });
        }}
      >
        {LABELS.map(([h, label]) => (
          <option key={h} value={h}>
            {label}
          </option>
        ))}
      </Select>
    </Field>
  );
}
