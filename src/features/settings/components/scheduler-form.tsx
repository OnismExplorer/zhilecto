"use client";

import { RadioCards } from "@/components/ui/choice";
import { NumberField } from "@/components/ui/number-field";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import type { Calibration } from "@/lib/review/config";
import { applyRating, describeInterval, type FixedConfig, type FsrsConfig, type Rating, type ReviewState, type SchedulerConfig } from "@/lib/review/scheduler";
import { calibrateSchedulerAction, resetCalibrationAction, saveSchedulerAction } from "../scheduler-actions";
import { scrollArea } from "@/components/ui/scroll-area";

type Props = { kind: "fixed" | "fsrs"; fixed: FixedConfig; fsrs: FsrsConfig; calibration: Calibration | null };

/** Intervals a sample history would get, so the effect of each setting is visible before saving. */
function simulate(config: SchedulerConfig, ratings: Rating[]) {
  let state: ReviewState | null = null;
  let t = new Date("2026-01-01T00:00:00Z");
  return ratings.map((r) => {
    const res = applyRating(state, r, t, config);
    state = res.state;
    t = res.state.dueAt!;
    return res.intervalSeconds;
  });
}

const SAMPLES: { label: string; ratings: Rating[] }[] = [
  { label: "连续熟悉", ratings: ["good", "good", "good", "good", "good", "good"] },
  { label: "先模糊再熟悉", ratings: ["hard", "good", "good", "good", "good"] },
  { label: "忘记后再熟悉", ratings: ["good", "good", "again", "good", "good"] },
];

export function SchedulerForm({ kind: initialKind, fixed: initialFixed, fsrs: initialFsrs, calibration }: Props) {
  const router = useRouter();
  const [kind, setKind] = useState(initialKind);
  const [fixed, setFixed] = useState({
    againMinutes: String(initialFixed.againMinutes),
    hardHours: String(initialFixed.hardHours),
    goodDays: initialFixed.goodDays.join(", "),
  });
  const [fsrs, setFsrs] = useState({
    retention: String(initialFsrs.retention),
    maximumDays: String(initialFsrs.maximumDays),
    againMinutes: String(initialFsrs.againMinutes),
  });
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const draft: SchedulerConfig | null = useMemo(() => {
    if (kind === "fixed") {
      const goodDays = fixed.goodDays.split(/[,，\s]+/).filter(Boolean).map(Number);
      const c = { kind: "fixed" as const, againMinutes: Number(fixed.againMinutes), hardHours: Number(fixed.hardHours), goodDays };
      return c.againMinutes > 0 && c.hardHours > 0 && goodDays.length && goodDays.every((d) => d > 0) ? c : null;
    }
    const c = {
      kind: "fsrs" as const,
      retention: Number(fsrs.retention),
      maximumDays: Number(fsrs.maximumDays),
      againMinutes: Number(fsrs.againMinutes),
      weights: initialFsrs.weights,
    };
    return c.retention >= 0.7 && c.retention <= 0.97 && c.maximumDays >= 7 && c.againMinutes > 0 ? c : null;
  }, [kind, fixed, fsrs, initialFsrs.weights]);

  const payload = () =>
    kind === "fixed"
      ? { kind, againMinutes: fixed.againMinutes, hardHours: fixed.hardHours, goodDays: fixed.goodDays.split(/[,，\s]+/).filter(Boolean) }
      : { kind, retention: fsrs.retention, maximumDays: fsrs.maximumDays, againMinutes: fsrs.againMinutes, weights: initialFsrs.weights };

  return (
    <div className="space-y-6">
      <RadioCards
        aria-label="复习算法"
        columns={2}
        value={kind}
        onChange={setKind}
        options={[
          { value: "fixed", label: "固定间隔（默认）", description: "可解释：不会 10 分钟、模糊 1 天、熟悉按 1/3/7/14/30 天递增。" },
          { value: "fsrs", label: "FSRS 记忆模型", description: "根据每道题的稳定性与难度估计遗忘，按目标记忆率安排；可用你的记录校准。" },
        ]}
      />

      {kind === "fixed" ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="「不会」后（分钟）" htmlFor="fx-again" error={errors.againMinutes}>
            <NumberField id="fx-again" min={1} max={1440} value={Number(fixed.againMinutes)} onChange={(n) => setFixed({ ...fixed, againMinutes: String(n) })} />
          </Field>
          <Field label="「模糊」后（小时）" htmlFor="fx-hard" error={errors.hardHours}>
            <NumberField id="fx-hard" min={1} max={168} value={Number(fixed.hardHours)} onChange={(n) => setFixed({ ...fixed, hardHours: String(n) })} />
          </Field>
          <Field label="「熟悉」阶梯（天）" htmlFor="fx-good" hint="逗号分隔，逐级不减" error={errors.goodDays}>
            <Input id="fx-good" value={fixed.goodDays} onChange={(e) => setFixed({ ...fixed, goodDays: e.target.value })} />
          </Field>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="目标记忆率" htmlFor="fs-ret" hint="到期时预计还能想起的概率，0.70–0.97" error={errors.retention}>
              <NumberField id="fs-ret" step={0.01} min={0.7} max={0.97} value={Number(fsrs.retention)} onChange={(n) => setFsrs({ ...fsrs, retention: String(n) })} />
            </Field>
            <Field label="最长间隔（天）" htmlFor="fs-max" error={errors.maximumDays}>
              <NumberField id="fs-max" min={7} max={3650} value={Number(fsrs.maximumDays)} onChange={(n) => setFsrs({ ...fsrs, maximumDays: String(n) })} />
            </Field>
            <Field label="「不会」后（分钟）" htmlFor="fs-again" error={errors.againMinutes}>
              <NumberField id="fs-again" min={1} max={1440} value={Number(fsrs.againMinutes)} onChange={(n) => setFsrs({ ...fsrs, againMinutes: String(n) })} />
            </Field>
          </div>
          <div className="rounded-xl bg-paper-2/60 p-4 text-meta leading-relaxed text-ink-2">
            {initialFsrs.weights && calibration ? (
              <>
                正在使用根据你的 {calibration.reviews} 次复习（{calibration.items} 道题）校准的个人参数。留出的 20% 记录上预测误差（对数损失）从{" "}
                {calibration.lossBefore.toFixed(3)} 降到 {calibration.lossAfter.toFixed(3)}。
              </>
            ) : (
              <>使用 FSRS-4.5 公开的默认参数。积累足够的复习记录（约 150 次跨天复习）后，可以用自己的记录校准。</>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                loading={pending}
                onClick={() =>
                  start(async () => {
                    setMsg({ tone: "info", text: "正在用你的复习记录校准，可能需要几秒…" });
                    const res = await callAction(() => calibrateSchedulerAction());
                    if (!res.ok) return setMsg({ tone: "error", text: res.message });
                    const d = res.data;
                    if (d.ok) {
                      setMsg({ tone: "success", text: `校准完成：预测误差 ${d.lossBefore.toFixed(3)} → ${d.lossAfter.toFixed(3)}。保存后生效。` });
                      router.refresh();
                    } else {
                      setMsg({
                        tone: "info",
                        text:
                          d.reason === "not_enough_data"
                            ? `记录还不够：目前有 ${d.reviews} 次可用于校准的跨天复习，至少需要 ${d.needed} 次。`
                            : "个人参数没有比默认参数预测得更准，继续使用默认参数。",
                      });
                    }
                  })
                }
              >
                用我的记录校准
              </Button>
              {initialFsrs.weights && (
                <Button
                  size="sm"
                  variant="danger-ghost"
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const res = await callAction(() => resetCalibrationAction());
                      setMsg(res.ok ? { tone: "success", text: "已恢复默认参数。" } : { tone: "error", text: res.message });
                      router.refresh();
                    })
                  }
                >
                  恢复默认参数
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {draft && (
        <div className={scrollArea("x")}>
          <table className="w-full min-w-[420px] text-left text-meta">
            <caption className="mb-2 text-left text-xs text-ink-3">示例：按这些设置，下一次复习分别安排在多久之后</caption>
            <tbody>
              {SAMPLES.map((s) => (
                <tr key={s.label} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 font-normal whitespace-nowrap text-ink-3">
                    {s.label}
                  </th>
                  <td className="py-2 tabular text-ink-2">{simulate(draft, s.ratings).map(describeInterval).join(" → ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          loading={pending}
          onClick={() =>
            start(async () => {
              setErrors({});
              const res = await callAction(() => saveSchedulerAction(payload()));
              if (res.ok) {
                setMsg({ tone: "success", text: "复习算法已保存。已有题目的到期时间不变，下一次自评起按新设置安排。" });
                router.refresh();
              } else {
                setErrors(res.fieldErrors ?? {});
                setMsg({ tone: "error", text: res.message });
              }
            })
          }
        >
          保存复习算法
        </Button>
        <span className="text-xs text-ink-3">切换算法不会重新计算已有的到期时间。</span>
      </div>
    </div>
  );
}
