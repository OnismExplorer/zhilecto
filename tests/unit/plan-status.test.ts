import { describe, expect, it } from "vitest";
import { planHint, planStatus } from "@/features/practice/plan-status";
import { startOfNextLocalDay } from "@/lib/time";

const SH = "Asia/Shanghai";
// 2026-12-18 14:00 in Shanghai.
const now = new Date("2026-12-18T06:00:00Z");
const at = (iso: string) => new Date(iso);

describe("start of the next local day", () => {
  it("is the coming local midnight, also across month and year ends", () => {
    expect(startOfNextLocalDay(now, SH).toISOString()).toBe("2026-12-18T16:00:00.000Z");
    expect(startOfNextLocalDay(at("2026-12-31T15:59:59Z"), SH).toISOString()).toBe("2026-12-31T16:00:00.000Z");
    expect(startOfNextLocalDay(at("2026-12-31T16:00:00Z"), SH).toISOString()).toBe("2027-01-01T16:00:00.000Z");
  });

  it("follows DST: the day after the US spring-forward starts at UTC-4", () => {
    expect(startOfNextLocalDay(at("2026-03-08T12:00:00Z"), "America/New_York").toISOString()).toBe("2026-03-09T04:00:00.000Z");
  });
});

describe("按计划复习 status", () => {
  it("something to do now is ready, whatever comes later", () => {
    const s = planStatus({ available: 2, nextDueAt: at("2026-12-18T06:10:00Z"), laterToday: 1, now, timezone: SH });
    expect(s).toEqual({ kind: "ready", available: 2 });
    expect(planHint(s)).toBe("2 道可做");
  });

  it("a 不会 ten minutes ago is due later today, not done", () => {
    const s = planStatus({ available: 0, nextDueAt: at("2026-12-18T06:10:00Z"), laterToday: 1, now, timezone: SH });
    expect(s).toMatchObject({ kind: "later", laterToday: 1, nextLabel: "今天 14:10" });
    expect(planHint(s)).toBe("稍后 1 道 · 14:10");
  });

  it("the last minute of the local day is still today; local midnight is tomorrow", () => {
    expect(planStatus({ available: 0, nextDueAt: at("2026-12-18T15:59:00Z"), laterToday: 1, now, timezone: SH }).kind).toBe("later");
    const s = planStatus({ available: 0, nextDueAt: at("2026-12-18T16:00:00Z"), laterToday: 0, now, timezone: SH });
    expect(s).toEqual({ kind: "done", nextLabel: "明天 00:00" });
    expect(planHint(s)).toBe("今日已完成");
  });

  it("the same instant is later-today in one time zone and tomorrow in another", () => {
    const due = at("2026-12-18T17:00:00Z");
    expect(planStatus({ available: 0, nextDueAt: due, laterToday: 1, now, timezone: "UTC" }).kind).toBe("later");
    expect(planStatus({ available: 0, nextDueAt: due, laterToday: 0, now, timezone: SH }).kind).toBe("done");
  });

  it("nothing scheduled at all is done", () => {
    expect(planStatus({ available: 0, nextDueAt: null, laterToday: 0, now, timezone: SH })).toEqual({ kind: "done", nextLabel: null });
  });

  it("once the due time passes the page re-reads; a stale due time is not shown as later", () => {
    // The overview is re-read at the due time; until then a past due time must not count as later.
    expect(planStatus({ available: 0, nextDueAt: at("2026-12-18T05:59:00Z"), laterToday: 0, now, timezone: SH }).kind).toBe("done");
    expect(planStatus({ available: 1, nextDueAt: null, laterToday: 0, now, timezone: SH }).kind).toBe("ready");
  });
});
