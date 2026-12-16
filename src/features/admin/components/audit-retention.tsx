"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { saveAuditRetentionAction } from "../actions";
import { AUDIT_KINDS, RETENTION_LABELS, type AuditKind } from "../audit-labels";

type Retention = Record<AuditKind, number | null>;

/** 操作日志保留: for each kind of change, how long its entries stay (the scheduler drops older ones). */
export function AuditRetentionSettings({ initial }: { initial: Retention }) {
  const router = useRouter();
  const [value, setValue] = useState<Retention>(initial);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const kinds = Object.keys(AUDIT_KINDS) as AuditKind[];
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setNotice(null);
        start(async () => {
          const res = await callAction(() => saveAuditRetentionAction(value));
          setNotice(res.ok ? { ok: true, message: "已保存。超过保留时间的日志会在几分钟内自动删除。" } : { ok: false, message: res.message });
          if (res.ok) router.refresh();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {kinds.map((k) => (
          <Field key={k} label={`${AUDIT_KINDS[k].label}类操作`} htmlFor={`keep-${k}`} hint={AUDIT_KINDS[k].description}>
            <Select
              id={`keep-${k}`}
              value={value[k] == null ? "" : String(value[k])}
              onChange={(e) => setValue({ ...value, [k]: e.target.value ? Number(e.target.value) : null })}
            >
              {RETENTION_LABELS.map(([d, label]) => (
                <option key={d} value={d}>
                  {label}
                </option>
              ))}
              <option value="">永久保留</option>
            </Select>
          </Field>
        ))}
      </div>
      {notice && <Alert tone={notice.ok ? "success" : "error"}>{notice.message}</Alert>}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={pending}>
          保存保留时间
        </Button>
      </div>
    </form>
  );
}
