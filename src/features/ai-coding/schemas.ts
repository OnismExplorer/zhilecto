import { z } from "zod";
import type { CodingStyle } from "@/lib/coding-task";
import type { ModelProtocol } from "@/features/ai/protocol";

export const submissionInput = z.object({
  requestId: z.uuid(), questionId: z.uuid(), mode: z.enum(["prompt", "artifact"]),
  content: z.string().trim().min(1, "请先填写提示词或源码").max(100000),
  trials: z.number().int().min(1).max(5).default(3),
}).strict().superRefine((v, ctx) => {
  if (v.mode === "prompt" && v.content.length > 12000) ctx.addIssue({ code: "custom", path: ["content"], message: "提示词最多 12000 字符" });
  if (v.mode === "artifact" && v.trials !== 1) ctx.addIssue({ code: "custom", path: ["trials"], message: "直接提交源码只评测一次" });
});
export type Trial = { index: number; passed: number; total: number; code: string; outcome: "judged" | "invalid_artifact"; source?: string; verdict?: string;
  /** Why it did not run to the end, or why the model gave no code. */
  message?: string; inputTokens: number; outputTokens: number };
export type ModelProfile = { model: string; baseURL: string | null; provider?: ModelProtocol; maxTokens: number; sampling: "provider-default"; protocol: "prompt-only-v1" };
export type Snapshot = { questionVersion: number; language: string; style?: CodingStyle; starter: string; taskHash: string; cases: number; profile: ModelProfile | null };
export type CodingSubmission = { id: string; questionId: string; mode: "prompt" | "artifact"; content: string; plannedTrials: number; snapshot: Snapshot; trials: Trial[];
  status: "queued" | "running" | "completed" | "infra_failed" | "cancelled"; error: string | null; createdAt: Date; updatedAt: Date; leaseToken: string | null; leaseUntil: Date | null };
export class CodingFailure extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function summarize(trials: Trial[], planned: number) {
  const n = trials.length;
  return { validTrials: n, plannedTrials: planned,
    meanCasePassRate: n ? trials.reduce((sum, t) => sum + t.passed / t.total, 0) / n : null,
    fullySolvedRate: n ? trials.filter((t) => t.passed === t.total).length / n : null,
    inputTokens: trials.reduce((n, t) => n + t.inputTokens, 0), outputTokens: trials.reduce((n, t) => n + t.outputTokens, 0),
  };
}
