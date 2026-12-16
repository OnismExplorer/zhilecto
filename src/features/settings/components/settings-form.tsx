"use client";

import { useRouter } from "next/navigation";
import { NumberField } from "@/components/ui/number-field";
import { useMemo, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { saveSettingsAction } from "../actions";

const COMMON_ZONES = [
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Taipei",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];

export function SettingsForm({ timezone, dailyNewLimit, dailyGoal }: { timezone: string; dailyNewLimit: number; dailyGoal: number }) {
  const router = useRouter();
  const [tz, setTz] = useState(timezone);
  const [limit, setLimit] = useState(String(dailyNewLimit));
  const [goal, setGoal] = useState(dailyGoal);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const zones = useMemo(() => {
    let all: string[] = COMMON_ZONES;
    try {
      all = Intl.supportedValuesOf("timeZone");
    } catch {
      /* older browsers */
    }
    return [...new Set([timezone, ...COMMON_ZONES, ...all])];
  }, [timezone]);

  return (
    <form
      className="space-y-6 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        setErrors({});
        start(async () => {
          const res = await callAction(() => saveSettingsAction({ timezone: tz, dailyNewLimit: limit, dailyGoal: goal }));
          if (res.ok) {
            setResult({ ok: true, message: "设置已保存。" });
            router.refresh();
          } else {
            setErrors(res.fieldErrors ?? {});
            setResult({ ok: false, message: res.message });
          }
        });
      }}
    >
      <Field label="时区" htmlFor="timezone" hint="用于“今日”统计与时间显示。更改时区不会重新计算已有的到期时间。" error={errors.timezone}>
        <Select id="timezone" value={tz} onChange={(e) => setTz(e.target.value)}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="每日新题上限" htmlFor="dailyNewLimit" hint="每天最多首次学习的新题数量，0–20。按你所在时区的日期统计。" error={errors.dailyNewLimit}>
        <NumberField id="dailyNewLimit" min={0} max={20} value={Number(limit)} onChange={(n) => setLimit(String(n))} className="w-40" suffix="道" />
      </Field>
      <Field label="每日学习目标" htmlFor="dailyGoal" hint="每天完成多少次自评、卡片或考试作答算达标；“今日”页的目标环与连续天数据此计算。" error={errors.dailyGoal}>
        <NumberField id="dailyGoal" min={1} max={200} value={goal} onChange={setGoal} className="w-40" suffix="次" />
      </Field>
      {result && <Alert tone={result.ok ? "success" : "error"}>{result.message}</Alert>}
      <Button type="submit" variant="primary" loading={pending}>
        保存设置
      </Button>
    </form>
  );
}
