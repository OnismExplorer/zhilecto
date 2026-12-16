import { describe, expect, it } from "vitest";
import { addMonths, parseNatural, readNumber, relativeDay, toKey } from "@/lib/date-parse";

// Sunday 29 November 2026.
const NOW = new Date(2026, 10, 29, 15, 20);
const day = (s: string, prefer?: "future" | "past" | "nearest") => {
  const p = parseNatural(s, NOW, { prefer });
  return p ? toKey(p.date) : null;
};
const at = (s: string) => {
  const p = parseNatural(s, NOW, { withTime: true, prefer: "future" });
  const t = p?.time ? `${String(p.time.h).padStart(2, "0")}:${String(p.time.m).padStart(2, "0")}` : "--:--";
  return p ? `${toKey(p.date)} ${t}` : null;
};

describe("readNumber", () => {
  it("reads digits and Chinese numerals up to 99", () => {
    expect(readNumber("12")).toBe(12);
    expect(readNumber("十")).toBe(10);
    expect(readNumber("十二")).toBe(12);
    expect(readNumber("二十")).toBe(20);
    expect(readNumber("二十三")).toBe(23);
    expect(readNumber("两")).toBe(2);
    expect(readNumber("十十")).toBeNull();
    expect(readNumber("abc")).toBeNull();
  });
});

describe("parseNatural: dates", () => {
  it("named days", () => {
    expect(day("今天")).toBe("2026-11-29");
    expect(day("明天")).toBe("2026-11-30");
    expect(day("后天")).toBe("2026-12-01");
    expect(day("大后天")).toBe("2026-12-02");
    expect(day("昨天")).toBe("2026-11-28");
  });
  it("spans from today", () => {
    expect(day("3天后")).toBe("2026-12-02");
    expect(day("三 天 以后")).toBe("2026-12-02");
    expect(day("两周后")).toBe("2026-12-13");
    expect(day("1个月后")).toBe("2026-12-29");
    expect(day("一年后")).toBe("2027-11-29");
    expect(day("10天前")).toBe("2026-11-19");
    expect(day("半个月后")).toBe("2026-12-14");
  });
  it("weekdays (weeks start on Monday)", () => {
    // Today is a Sunday: this week ran from Monday 23 November.
    expect(day("本周三")).toBe("2026-11-25");
    expect(day("下周一")).toBe("2026-11-30");
    expect(day("下星期五")).toBe("2026-12-04");
    expect(day("上周日")).toBe("2026-11-22");
    expect(day("下下周二")).toBe("2026-12-08");
    expect(day("周三")).toBe("2026-11-25");
    expect(day("周三", "future")).toBe("2026-12-02");
    expect(day("周日", "future")).toBe("2026-11-29");
  });
  it("ends and starts of months and years", () => {
    expect(day("月底")).toBe("2026-11-30");
    expect(day("下月底")).toBe("2026-12-31");
    expect(day("下个月初")).toBe("2026-12-01");
    expect(day("年底")).toBe("2026-12-31");
    expect(day("明年年初")).toBe("2027-01-01");
    expect(day("下个月")).toBe("2026-12-29");
    expect(day("下月5号")).toBe("2026-12-05");
    expect(day("本月二十日")).toBe("2026-11-20");
  });
  it("written dates", () => {
    expect(day("2026-12-25")).toBe("2026-12-25");
    expect(day("2026/1/5")).toBe("2026-01-05");
    expect(day("2026.12.25")).toBe("2026-12-25");
    expect(day("2026年12月25日")).toBe("2026-12-25");
    expect(day("20261225")).toBe("2026-12-25");
    expect(day("12.25")).toBe("2026-12-25");
    expect(day("12月25号")).toBe("2026-12-25");
    expect(day("十二月二十五")).toBe("2026-12-25");
    expect(day("明年3月1日")).toBe("2027-03-01");
  });
  it("a date without its year or month follows the preference", () => {
    expect(day("3-1")).toBe("2026-03-01");
    expect(day("3-1", "future")).toBe("2027-03-01");
    expect(day("12-31", "past")).toBe("2025-12-31");
    expect(day("5号")).toBe("2026-11-05");
    expect(day("5号", "future")).toBe("2026-12-05");
  });
  it("rejects what is not a date", () => {
    expect(day("2026-02-30")).toBeNull();
    expect(day("13.01")).toBeNull();
    expect(day("hello")).toBeNull();
    expect(day("")).toBeNull();
    expect(day("明天9点")).toBeNull(); // a time is only read with withTime
  });
});

describe("parseNatural: times", () => {
  it("reads a time after the day", () => {
    expect(at("明天9点")).toBe("2026-11-30 09:00");
    expect(at("明天 9 点半")).toBe("2026-11-30 09:30");
    expect(at("下周一下午3点15分")).toBe("2026-11-30 15:15");
    expect(at("12.25 20:30")).toBe("2026-12-25 20:30");
    expect(at("今晚8点")).toBe("2026-11-29 20:00");
    expect(at("下午2点")).toBe("2026-11-29 14:00");
    expect(at("18：05")).toBe("2026-11-29 18:05");
  });
  it("keeps a day without a time, and rejects impossible times", () => {
    expect(at("明天")).toBe("2026-11-30 --:--");
    expect(at("明天25点")).toBeNull();
    expect(at("明天9:75")).toBeNull();
  });
});

describe("helpers", () => {
  it("relativeDay", () => {
    const today = new Date(2026, 10, 29);
    expect(relativeDay(new Date(2026, 10, 29), today)).toBe("今天");
    expect(relativeDay(new Date(2026, 10, 30), today)).toBe("明天");
    expect(relativeDay(new Date(2026, 11, 5), today)).toBe("6 天后");
    expect(relativeDay(new Date(2026, 11, 27), today)).toBe("4 周后");
    expect(relativeDay(new Date(2026, 10, 20), today)).toBe("9 天前");
  });
  it("addMonths clamps to the end of the month", () => {
    expect(toKey(addMonths(new Date(2026, 0, 31), 1))).toBe("2026-02-28");
    expect(toKey(addMonths(new Date(2024, 0, 31), 1))).toBe("2024-02-29");
  });
});
