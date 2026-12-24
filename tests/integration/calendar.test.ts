import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { calendarFeed, calendarSettings, closeCalendar, openCalendar, readCalendarToken, saveCalendarOptions } from "@/features/calendar/service";
import { CALENDAR_DEFAULTS } from "@/features/calendar/feed";
import { createPlan, planInput } from "@/features/plans/service";
import { createQuestion } from "@/features/questions/service";
import { ensureTopic } from "@/features/taxonomy/service";
import { shiftDay } from "@/features/engagement/streak";
import { localDateKey } from "@/lib/time";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
const SITE = "https://zl.example";
const read = async (token: string) => (await calendarFeed(token, SITE))?.replace(/\r\n /g, "") ?? null;

describe("calendar feed", () => {
  it("shows what is due and the plans' target dates of its own account only, until the address is changed or closed", async () => {
    const u = await createUser(), other = await createUser();
    const today = localDateKey(new Date(), "Asia/Shanghai");
    for (const [owner, name] of [[u, "我的面试"], [other, "别人的计划"]] as const) {
      await withUser(owner, async (tx) => {
        const topic = { id: (await ensureTopic(tx, owner, `专题 ${name}`))! };
        const q = await createQuestion(tx, owner, QUESTION);
        await tx`INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at) VALUES (${q.id}, ${owner}, 'good', 1, 1, ${tx.now}, ${new Date(Date.now() + 3 * 86400_000)})`;
        await createPlan(tx, owner, planInput.parse({ name, targetRole: "工程师", targetDate: shiftDay(today, 10), dailyGoal: 5, topicIds: [topic.id] }));
        await createPlan(tx, owner, planInput.parse({ name: "过去的", targetDate: shiftDay(today, -1), dailyGoal: 5, topicIds: [topic.id] }));
      });
    }
    expect(await withUser(u, (tx) => calendarSettings(tx, u))).toEqual({ token: null, options: CALENDAR_DEFAULTS });
    // Options are kept only for an open feed.
    await withUser(u, (tx) => saveCalendarOptions(tx, { ...CALENDAR_DEFAULTS, time: "21:00" }));
    expect((await withUser(u, (tx) => calendarSettings(tx, u))).options.time).toBe("");

    const { token } = await withUser(u, (tx) => openCalendar(tx, u));
    expect((await withUser(u, (tx) => calendarSettings(tx, u))).token).toBe(token);
    const file = await read(token!);
    expect(file).toContain("SUMMARY:复习 1 题");
    expect(file).toContain(`DTSTART;VALUE=DATE:${shiftDay(today, 3).replace(/-/g, "")}`);
    expect(file).toContain("SUMMARY:我的面试（目标日）");
    expect(file).toContain(`DTSTART;VALUE=DATE:${shiftDay(today, 10).replace(/-/g, "")}`);
    expect(file).toContain(`URL:${SITE}/today`);
    expect(file).not.toMatch(/别人的计划|过去的/);
    // Neither the address nor the account's id is in what the calendar shows.
    expect(file).not.toContain(u);
    expect(await read(`${token}.ics`)).toContain("我的面试");

    await withUser(u, (tx) => saveCalendarOptions(tx, { ...CALENDAR_DEFAULTS, plans: false, time: "21:00", alarm: true }));
    const timed = await read(token!);
    expect(timed).toContain(`DTSTART:${shiftDay(today, 3).replace(/-/g, "")}T130000Z`);
    expect(timed).toContain("TRIGGER:PT0M");
    expect(timed).not.toContain("我的面试");
    await expect(withUser(u, (tx) => saveCalendarOptions(tx, { ...CALENDAR_DEFAULTS, time: "25:00" }))).rejects.toThrow();

    // Another account, a changed key or a changed signature: not an address of this site.
    const [, key, signature] = token!.split(".");
    for (const bad of [`${other}.${key}.${signature}`, `${u}.${"A".repeat(16)}.${signature}`, `${u}.${key}.${"A".repeat(32)}`, `${u}.${key}`, u, "", "../x"]) {
      expect(readCalendarToken(bad)).toBeNull();
      expect(await read(bad)).toBeNull();
    }

    // A new address keeps the options and ends the old one; closing ends that, too.
    const next = await withUser(u, (tx) => openCalendar(tx, u));
    expect(next.options.time).toBe("21:00");
    expect(await read(token!)).toBeNull();
    expect(await read(next.token!)).toContain("复习 1 题");
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${tx.now} WHERE id = ${u}`, u);
    expect(await read(next.token!)).toBeNull();
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = NULL WHERE id = ${u}`, u);
    expect(await read(next.token!)).not.toBeNull();
    await withUser(u, (tx) => closeCalendar(tx));
    expect(await read(next.token!)).toBeNull();
  });
});
