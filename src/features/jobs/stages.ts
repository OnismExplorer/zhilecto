import { localDateKey } from "@/lib/time";

/** 求职进度: the stages of an application and the kinds and results of its rounds (shared with the browser). */
export const STAGES = ["wish", "applied", "interviewing", "offer", "rejected", "withdrawn"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { wish: "想投", applied: "已投递", interviewing: "面试中", offer: "Offer", rejected: "未通过", withdrawn: "已放弃" };

/** The board's columns: the two endings share one. */
export const COLUMNS = [
  { key: "wish", label: "想投", stages: ["wish"] },
  { key: "applied", label: "已投递", stages: ["applied"] },
  { key: "interviewing", label: "面试中", stages: ["interviewing"] },
  { key: "offer", label: "Offer", stages: ["offer"] },
  { key: "ended", label: "已结束", stages: ["rejected", "withdrawn"] },
] as const satisfies readonly { key: string; label: string; stages: readonly Stage[] }[];
export type ColumnKey = (typeof COLUMNS)[number]["key"];
export const columnOf = (stage: Stage): ColumnKey => (stage === "rejected" || stage === "withdrawn" ? "ended" : stage);

export const MODES = ["online", "onsite", "phone", "written"] as const;
export type Mode = (typeof MODES)[number];
export const MODE_LABEL: Record<Mode, string> = { online: "视频", onsite: "现场", phone: "电话", written: "笔试" };

export const ROUND_OUTCOMES = ["pending", "passed", "failed", "cancelled"] as const;
export type RoundOutcome = (typeof ROUND_OUTCOMES)[number];
export const OUTCOME_LABEL: Record<RoundOutcome, string> = { pending: "待定", passed: "通过", failed: "未通过", cancelled: "已取消" };

export const ROUND_NAMES = ["笔试", "一面", "二面", "三面", "交叉面", "主管面", "HR 面"];
/** What a new round is probably called: the usual name after the ones already there. */
export function nextRoundName(taken: string[]): string {
  const order = ["一面", "二面", "三面", "HR 面"];
  const last = Math.max(-1, ...taken.map((t) => order.indexOf(t)));
  return order[last + 1] ?? "";
}

export type Round = {
  id: string;
  jobId: string;
  name: string;
  startsAt: Date | null;
  minutes: number;
  mode: Mode;
  place: string;
  note: string;
  outcome: RoundOutcome;
  reviewedAt: Date | null;
  reviewNote: string;
  questionIds: string[];
};
export type Job = {
  id: string;
  company: string;
  role: string;
  stage: Stage;
  appliedOn: string | null;
  link: string;
  place: string;
  salary: string;
  jd: string;
  notes: string;
  planId: string | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  rounds: Round[];
};

export const roundEnd = (r: Pick<Round, "startsAt" | "minutes">) => (r.startsAt ? new Date(r.startsAt).getTime() + r.minutes * 60_000 : null);
/** A round still ahead (or going on): not cancelled, not decided. */
export const isAhead = (r: Round, now: Date) => r.outcome === "pending" && !r.reviewedAt && r.startsAt !== null && roundEnd(r)! > now.getTime();

/** The job's next round, if one has a time. */
export const nextRound = (job: Pick<Job, "rounds">, now: Date): Round | null =>
  job.rounds.filter((r) => isAhead(r, now)).sort((a, b) => new Date(a.startsAt!).getTime() - new Date(b.startsAt!).getTime())[0] ?? null;

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400_000);
export const daysBetween = dayDiff;

/** When a round is, as one says it: 今天 14:00, 明天 9:30, 12月5日 周六 14:00. */
export function roundWhen(at: Date | string, now: Date, tz: string): string {
  const d = new Date(at);
  const time = new Intl.DateTimeFormat("zh-CN", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  const diff = dayDiff(localDateKey(d, tz), localDateKey(now, tz));
  const near = { "-1": "昨天", "0": "今天", "1": "明天", "2": "后天" }[String(diff)];
  if (near) return `${near} ${time}`;
  const day = new Intl.DateTimeFormat("zh-CN", { timeZone: tz, month: "long", day: "numeric" }).format(d);
  const weekday = new Intl.DateTimeFormat("zh-CN", { timeZone: tz, weekday: "short" }).format(d);
  return `${day} ${weekday} ${time}`;
}

/** Applications with no news for this many days are pointed out. */
export const QUIET_DAYS = 14;

export type JobStats = { applied: number; interviewed: number; offers: number };
/** How far the applications got: sent, invited to a round, offered. */
export function jobStats(jobs: Pick<Job, "stage" | "rounds" | "appliedOn">[]): JobStats {
  const sent = jobs.filter((j) => j.stage !== "wish" && (j.stage !== "withdrawn" || j.appliedOn || j.rounds.length));
  return {
    applied: sent.length,
    interviewed: sent.filter((j) => j.stage === "interviewing" || j.stage === "offer" || j.rounds.some((r) => r.outcome !== "cancelled")).length,
    offers: sent.filter((j) => j.stage === "offer").length,
  };
}
