"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { saveSiteLimitsAction, saveUserLimitsAction } from "../model-settings-actions";

type Limits = { hourly: number; daily: number | null };
type OwnLimits = { hourly: number | null; daily: number | null };

/** A limit that can be switched off (null), or kept at a number of calls. */
function OptionalLimit({ label, hint, value, fallback, max, onChange }: { label: string; hint: string; value: number | null; fallback: number; max: number; onChange: (v: number | null) => void }) {
  const id = useId();
  return (
    <div>
      <Switch checked={value != null} onChange={(on) => onChange(on ? fallback : null)} label={label} description={hint} />
      {value != null && <NumberField id={id} aria-label={label} className="mt-2 max-w-48" value={value} min={1} max={max} suffix="次" onChange={onChange} />}
    </div>
  );
}

/** The limits of every account without its own. */
export function SiteLimitsForm({ initial }: { initial: Limits }) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState(initial);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setNotice(null);
        start(async () => {
          const res = await callAction(() => saveSiteLimitsAction(value));
          setNotice(res.ok ? { ok: true, message: "已保存，下一次调用起生效。" } : { ok: false, message: res.message });
          if (res.ok) router.refresh();
        });
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="每人每小时最多调用" htmlFor={id} hint="自己的模型和共享模型都算，防止误操作或脚本反复调用。">
          <NumberField id={id} className="max-w-48" value={value.hourly} min={1} max={1000} suffix="次" onChange={(hourly) => setValue({ ...value, hourly })} />
        </Field>
        <OptionalLimit
          label="限制共享模型每天的用量"
          hint="24 小时内每人最多使用共享模型的次数；用自己密钥的不受限制。"
          value={value.daily}
          fallback={50}
          max={100_000}
          onChange={(daily) => setValue({ ...value, daily })}
        />
      </div>
      {notice && (
        <div role="status">
          <Alert tone={notice.ok ? "success" : "error"}>{notice.message}</Alert>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={pending} disabled={value.hourly === initial.hourly && value.daily === initial.daily}>
          保存限额
        </Button>
      </div>
    </form>
  );
}

/** Opens one account's own limits, which replace the site's. */
export function UserLimitsButton({ user, site, own }: { user: { id: string; name: string }; site: Limits; own: OwnLimits }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(own);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const res = await callAction(() => saveUserLimitsAction(user.id, value));
      if (!res.ok) return void toast({ tone: "error", title: "没有保存", description: res.message });
      toast({ tone: "success", title: value.hourly == null && value.daily == null ? "已恢复为全站限额" : "已设置单独限额" });
      setOpen(false);
      router.refresh();
    });
  return (
    <>
      <Button size="sm" variant="ghost" aria-label={`设置限额：${user.name}`} onClick={() => (setValue(own), setOpen(true))}>
        <SlidersHorizontal className="size-4" aria-hidden="true" />
        限额
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="单独设置 AI 限额"
        description={`${user.name}。没有打开的项目跟随全站：每小时 ${site.hourly} 次，共享模型${site.daily == null ? "每天不限" : `每天 ${site.daily} 次`}。`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={pending} onClick={save}>
              保存
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <OptionalLimit label="单独设置每小时上限" hint="自己的模型和共享模型都算。" value={value.hourly} fallback={site.hourly} max={1000} onChange={(hourly) => setValue({ ...value, hourly })} />
          <OptionalLimit label="单独设置共享模型每天上限" hint="24 小时内使用共享模型的次数。" value={value.daily} fallback={site.daily ?? 50} max={100_000} onChange={(daily) => setValue({ ...value, daily })} />
        </div>
      </Dialog>
    </>
  );
}
