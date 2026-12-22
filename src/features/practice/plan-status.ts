import { describeDue, startOfNextLocalDay } from "@/lib/time";

/**
 * Where 按计划复习 stands right now. "later" is not "done": a question rated 不会 comes back in
 * minutes, so today still has work, only not yet. "done" means nothing else falls due today.
 */
export type PlanStatus =
  | { kind: "ready"; available: number }
  | { kind: "later"; laterToday: number; nextDueAt: Date; nextLabel: string }
  | { kind: "done"; nextLabel: string | null };

export function planStatus(input: { available: number; nextDueAt: Date | null; laterToday: number; now: Date; timezone: string }): PlanStatus {
  const { available, nextDueAt, laterToday, now, timezone } = input;
  if (available > 0) return { kind: "ready", available };
  const nextLabel = nextDueAt ? describeDue(nextDueAt, now, timezone) : null;
  if (nextDueAt && nextDueAt.getTime() > now.getTime() && nextDueAt < startOfNextLocalDay(now, timezone)) {
    return { kind: "later", laterToday: Math.max(1, laterToday), nextDueAt, nextLabel: nextLabel! };
  }
  return { kind: "done", nextLabel };
}

/** The tab hint under 按计划复习. */
export function planHint(s: PlanStatus): string {
  if (s.kind === "ready") return `${s.available} 道可做`;
  if (s.kind === "later") return `稍后 ${s.laterToday} 道 · ${s.nextLabel.replace(/^今天 /, "")}`;
  return "今日已完成";
}
