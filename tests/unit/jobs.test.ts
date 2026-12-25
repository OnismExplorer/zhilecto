import { describe, expect, it } from "vitest";
import { isAhead, jobStats, nextRound, nextRoundName, roundWhen, type Job, type Round } from "@/features/jobs/stages";

const round = (r: Partial<Round>): Round => ({ id: "r", jobId: "j", name: "一面", startsAt: null, minutes: 60, mode: "online", place: "", note: "", outcome: "pending", reviewedAt: null, reviewNote: "", questionIds: [], ...r });
const now = new Date("2026-12-25T06:00:00Z"); // 14:00 in Shanghai
const tz = "Asia/Shanghai";

describe("求职进度", () => {
  it("names the next round after those there are", () => {
    expect([[], ["笔试"], ["笔试", "一面"], ["一面", "二面"], ["一面", "二面", "三面"], ["HR 面"]].map(nextRoundName)).toEqual(["一面", "一面", "二面", "三面", "HR 面", ""]);
  });

  it("finds the round ahead: soonest first, one going on included, decided ones not", () => {
    const going = round({ id: "going", startsAt: new Date("2026-12-25T05:30:00Z") });
    const later = round({ id: "later", startsAt: new Date("2026-12-26T05:30:00Z") });
    expect(nextRound({ rounds: [later, going, round({ id: "open" })] }, now)?.id).toBe("going");
    expect(isAhead(round({ startsAt: new Date("2026-12-25T04:59:00Z") }), now)).toBe(false);
    expect(nextRound({ rounds: [{ ...later, outcome: "cancelled" }, { ...going, reviewedAt: now }] }, now)).toBeNull();
  });

  it("says when a round is in the account's time zone", () => {
    const when = (iso: string) => roundWhen(iso, now, tz);
    expect(when("2026-12-25T07:30:00Z")).toBe("今天 15:30");
    // Already tomorrow in Shanghai.
    expect(when("2026-12-25T16:30:00Z")).toBe("明天 00:30");
    expect(when("2026-12-24T01:00:00Z")).toBe("昨天 09:00");
    expect(when("2026-12-31T02:00:00Z")).toBe("12月31日 周四 10:00");
  });

  it("counts how far applications got", () => {
    const job = (stage: Job["stage"], rounds: Round[] = [], appliedOn: string | null = "2026-12-01") => ({ stage, rounds, appliedOn });
    expect(jobStats([job("wish"), job("applied"), job("applied", [round({ outcome: "cancelled" })]), job("rejected", [round({ outcome: "failed" })]), job("interviewing"), job("offer"), job("withdrawn", [], null)])).toEqual({ applied: 5, interviewed: 3, offers: 1 });
  });
});
