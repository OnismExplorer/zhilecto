import { z } from "zod";
import { validWeights } from "./fsrs";
import { DEFAULT_FIXED, DEFAULT_FSRS, type SchedulerConfig } from "./scheduler";

/** Stored in profiles.scheduler_params (JSON); validated on read and on save. */
export const fixedParams = z.object({
  againMinutes: z.coerce.number().int().min(1, "至少 1 分钟").max(1440, "最多 1440 分钟"),
  hardHours: z.coerce.number().int().min(1, "至少 1 小时").max(168, "最多 168 小时"),
  goodDays: z
    .array(z.coerce.number().int().min(1).max(3650))
    .min(1, "至少一个间隔")
    .max(10, "最多 10 个间隔")
    .refine((d) => d.every((v, i) => i === 0 || v >= d[i - 1]), "间隔需要逐级不减"),
});

export const fsrsParams = z.object({
  retention: z.coerce.number().min(0.7, "不低于 0.70").max(0.97, "不高于 0.97"),
  maximumDays: z.coerce.number().int().min(7, "至少 7 天").max(3650, "最多 3650 天"),
  againMinutes: z.coerce.number().int().min(1).max(1440),
  weights: z.array(z.number()).nullable().refine((w) => w === null || validWeights(w), "参数超出范围"),
});

export const schedulerInput = z.discriminatedUnion("kind", [
  fixedParams.extend({ kind: z.literal("fixed") }),
  fsrsParams.extend({ kind: z.literal("fsrs") }),
]);

export type StoredSchedulerParams = { fixed?: unknown; fsrs?: unknown; calibration?: Calibration };
export type Calibration = { at: string; reviews: number; items: number; lossBefore: number; lossAfter: number };

/** Both parameter sets are kept so switching back and forth does not lose settings. */
export function schedulerConfig(kind: string | null | undefined, params: unknown): SchedulerConfig {
  const p = (params ?? {}) as StoredSchedulerParams;
  if (kind === "fsrs") {
    const parsed = fsrsParams.safeParse({ ...DEFAULT_FSRS, ...(p.fsrs as object) });
    return { kind: "fsrs", ...(parsed.success ? parsed.data : DEFAULT_FSRS) };
  }
  const parsed = fixedParams.safeParse({ ...DEFAULT_FIXED, ...(p.fixed as object) });
  return { kind: "fixed", ...(parsed.success ? parsed.data : DEFAULT_FIXED) };
}

export function bothConfigs(params: unknown) {
  return {
    fixed: schedulerConfig("fixed", params) as Extract<SchedulerConfig, { kind: "fixed" }>,
    fsrs: schedulerConfig("fsrs", params) as Extract<SchedulerConfig, { kind: "fsrs" }>,
    calibration: ((params ?? {}) as StoredSchedulerParams).calibration ?? null,
  };
}
