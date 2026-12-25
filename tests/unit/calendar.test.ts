import { describe, expect, it } from "vitest";
import { CALENDAR_DEFAULTS, feedEvents, reviewMinutes, type FeedData } from "@/features/calendar/feed";
import { calendarFile, foldLine } from "@/lib/ics";
import { localMidnight, localTime } from "@/lib/time";

const now = new Date("2026-12-24T03:04:05.678Z");
const who = { tz: "Asia/Shanghai", site: "https://zl.example", id: "abc" };
const data: FeedData = {
  days: [{ date: "2026-12-24", questions: 7, cards: 0 }, { date: "2026-12-25", questions: 0, cards: 0 }, { date: "2026-12-26", questions: 20, cards: 5 }],
  overdue: 3,
  plans: [{ id: "p1", name: "前端, 面试; 冲刺", targetRole: "前端工程师", targetDate: "2026-12-31" }],
  rounds: [{ id: "r1", jobId: "j1", company: "星河", role: "前端", name: "一面", startsAt: new Date("2026-12-28T06:00:00Z"), minutes: 45, mode: "视频", place: "https://meet.example/1" }],
  challengeEnds: "2026-12-27",
};

describe("calendar feed", () => {
  it("writes one event a day with something due, the target dates and the challenge", () => {
    const events = feedEvents(data, CALENDAR_DEFAULTS, who);
    expect(events.map((e) => [e.title, "day" in e.at && e.at.day, e.alarm])).toEqual([
      ["复习 7 题", "2026-12-24", null],
      ["复习 20 题、5 张卡片", "2026-12-26", null],
      ["前端, 面试; 冲刺（目标日）", "2026-12-31", null],
      ["星河 一面", false, null],
      ["本周挑战今天截止", "2026-12-27", null],
    ]);
    expect(events[0].description).toContain("其中 3 项之前就到期了");
    expect(new Set(events.map((e) => e.uid)).size).toBe(5);
    expect(events.every((e) => e.uid.endsWith("-abc@zhilecto"))).toBe(true);
  });

  it("puts the review at the chosen time and asks for reminders", () => {
    const events = feedEvents(data, { ...CALENDAR_DEFAULTS, time: "20:30", alarm: true, challenge: false }, who);
    expect(events.find((e) => e.title === "星河 一面")).toMatchObject({ at: { start: new Date("2026-12-28T06:00:00Z"), minutes: 45 }, alarm: 60, url: "https://zl.example/jobs/j1", description: expect.stringContaining("视频：https://meet.example/1") });
    expect(events[0]).toMatchObject({ at: { start: new Date("2026-12-24T12:30:00Z"), minutes: 10 }, alarm: 0 });
    expect(events.find((e) => e.title.startsWith("前端"))).toMatchObject({ at: { day: "2026-12-31" }, alarm: 240 });
    // A whole-day review gives none.
    expect(feedEvents(data, { ...CALENDAR_DEFAULTS, alarm: true }, who)[0].alarm).toBeNull();
    expect(feedEvents(data, { ...CALENDAR_DEFAULTS, reviews: false, plans: false, interviews: false, challenge: false }, who)).toEqual([]);
    expect([reviewMinutes(1, 0), reviewMinutes(21, 0), reviewMinutes(500, 9)]).toEqual([10, 25, 120]);
  });

  it("is valid iCalendar: escaped, folded, with CRLF", () => {
    const file = calendarFile({ name: "知拾", events: feedEvents(data, { ...CALENDAR_DEFAULTS, alarm: true }, who), now, refreshHours: 4 });
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(file.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const line of file.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    const lines = file.replace(/\r\n /g, "").split("\r\n");
    expect(lines).toContain("SUMMARY:前端\\, 面试\\; 冲刺（目标日）");
    expect(lines).toContain("DTSTAMP:20261224T030405Z");
    // The end of a whole day is the next one, also across the year.
    expect(lines.slice(lines.indexOf("DTSTART;VALUE=DATE:20261231")).at(1)).toBe("DTEND;VALUE=DATE:20270101");
    expect(lines).toContain("TRIGGER:-PT240M");
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(5);
    expect(foldLine("知".repeat(30)).replace(/\r\n /g, "")).toBe("知".repeat(30));
  });

  it("finds a local time across daylight saving", () => {
    expect(localTime("2026-03-29", "20:00", "Europe/Berlin").toISOString()).toBe("2026-03-29T18:00:00.000Z");
    expect(localTime("2026-03-28", "20:00", "Europe/Berlin").toISOString()).toBe("2026-03-28T19:00:00.000Z");
    expect(localMidnight("2026-10-25", "Europe/Berlin").toISOString()).toBe("2026-10-24T22:00:00.000Z");
  });
});
