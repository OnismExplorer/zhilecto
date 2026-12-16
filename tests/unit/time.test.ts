import { describe, expect, it } from "vitest";
import { describeDue, isValidTimeZone, localDateKey, startOfLocalDay } from "@/lib/time";

describe("time zone helpers", () => {
  it("start of local day in Asia/Shanghai is 16:00 UTC of the previous date", () => {
    // 2026-10-25 01:30 in Shanghai = 2026-10-24T17:30Z
    expect(startOfLocalDay(new Date("2026-10-24T17:30:00Z"), "Asia/Shanghai").toISOString()).toBe("2026-10-24T16:00:00.000Z");
    // Just before local midnight → still the previous local day
    expect(startOfLocalDay(new Date("2026-10-24T15:59:59Z"), "Asia/Shanghai").toISOString()).toBe("2026-10-23T16:00:00.000Z");
  });

  it("the same instant falls on different local days per time zone", () => {
    const instant = new Date("2026-10-24T20:00:00Z");
    expect(localDateKey(instant, "Asia/Shanghai")).toBe("2026-10-25");
    expect(localDateKey(instant, "America/New_York")).toBe("2026-10-24");
    expect(localDateKey(instant, "UTC")).toBe("2026-10-24");
  });

  it("handles DST transitions", () => {
    // US DST starts 2026-03-08 at 02:00 local (UTC-5 → UTC-4); local midnight is still UTC-5.
    expect(startOfLocalDay(new Date("2026-03-08T15:00:00Z"), "America/New_York").toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(startOfLocalDay(new Date("2026-03-09T15:00:00Z"), "America/New_York").toISOString()).toBe("2026-03-09T04:00:00.000Z");
  });

  it("changing the display zone changes labels, not instants", () => {
    const now = new Date("2026-10-25T03:00:00Z");
    const due = new Date("2026-10-25T17:00:00Z"); // Shanghai: 10-26 01:00, UTC: 10-25 17:00
    expect(describeDue(due, now, "Asia/Shanghai")).toBe("明天 01:00");
    expect(describeDue(due, now, "UTC")).toBe("今天 17:00");
    expect(describeDue(new Date("2026-10-25T02:59:00Z"), now, "UTC")).toBe("已到期");
    expect(describeDue(null, now, "UTC")).toBe("新题");
  });

  it("validates IANA zones", () => {
    expect(isValidTimeZone("Asia/Shanghai")).toBe(true);
    expect(isValidTimeZone("Mars/Base")).toBe(false);
  });
});
