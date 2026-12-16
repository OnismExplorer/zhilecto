import { achievementByCode } from "@/features/achievements/catalog";
import { rewardById } from "./catalog";

/** What a ledger line was for, in words (积分明细). */
export function reasonLabel(reason: string, ref: string | null) {
  if (reason === "contribution") return "投稿被收录";
  if (reason === "first_contribution") return "第一次投稿被收录";
  if (reason === "goal") return `完成每日目标 · ${ref ?? ""}`;
  if (reason === "bloom") return `当天开花 · ${ref ?? ""}`;
  if (reason === "sunny_week") return `晴朗一周 · ${ref ?? ""} 起`;
  if (reason === "streak") return `连续学习 ${ref?.replace("streak-", "") ?? ""} 天`;
  if (reason === "weekly_share") return "分享周报";
  if (reason === "weekly_challenge") return `完成每周挑战 · ${ref?.split(":")[0] ?? ""} 起`;
  if (reason === "garden_share") return `分享月度花园 · ${ref ?? ""}`;
  if (reason === "achievement") return `解锁成就「${achievementByCode(ref ?? "")?.title ?? "成就"}」`;
  if (reason.startsWith("redeem:")) return `兑换「${rewardById(reason.slice(7))?.name ?? "商品"}」`;
  return reason;
}

/** A reward as the toast tells it the moment it is earned. */
export type RewardNote = {
  id: string;
  kind: "points" | "achievement";
  title: string;
  detail: string;
  delta: number;
  /** The achievement's code (its medal). */
  code?: string;
};

export function rewardNote(r: { id: string; reason: string; ref: string | null; delta: number }): RewardNote {
  const base = { id: r.id, delta: r.delta, kind: "points" as const };
  switch (r.reason) {
    case "goal":
      return { ...base, title: "今日目标达成", detail: "杯子灌满了，明天见" };
    case "bloom":
      return { ...base, title: "今天开花了", detail: "学到了目标的两倍" };
    case "sunny_week":
      return { ...base, title: "晴朗一周", detail: "七天一天不落" };
    case "streak":
      return { ...base, title: `连续学习 ${r.ref?.replace("streak-", "") ?? ""} 天`, detail: "里程碑奖励" };
    case "weekly_challenge":
      return { ...base, title: "完成每周挑战", detail: "参与就有，和对错无关" };
    case "achievement": {
      const a = achievementByCode(r.ref ?? "");
      return { ...base, kind: "achievement", code: r.ref ?? undefined, title: `解锁成就「${a?.title ?? "成就"}」`, detail: a?.desc ?? "" };
    }
    default:
      return { ...base, title: reasonLabel(r.reason, r.ref), detail: "积分到账" };
  }
}
