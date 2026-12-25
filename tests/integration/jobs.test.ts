import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { calendarFeed, openCalendar } from "@/features/calendar/service";
import { reminderSummary } from "@/features/engagement/reminders";
import { commitRestore, exportBackup } from "@/features/import-export/backup-service";
import { runInterviewReminders } from "@/features/jobs/reminders";
import { createJob, deleteJob, deleteRound, getJob, jobInput, linkPlan, listJobs, moveJob, reviewRound, roundInput, roundsToReview, saveRound, upcomingRounds, updateJob } from "@/features/jobs/service";
import { listNotifications } from "@/features/notifications/service";
import { pendingRetros } from "@/features/plans/retro";
import { createPlan, getPlan } from "@/features/plans/service";
import { ensureTopic } from "@/features/taxonomy/service";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
const TZ = "Asia/Shanghai", HOUR = 3600_000, DAY = 24 * HOUR;
/** The clock in Shanghai, `ms` from now, on a whole minute. */
const clock = (ms: number) => new Date(Date.now() + ms).toLocaleString("sv-SE", { timeZone: TZ }).slice(0, 16).replace(" ", "T");
const job = (u: string, input: object) => withUser(u, (tx) => createJob(tx, u, jobInput.parse(input), TZ));
const round = (u: string, jobId: string, input: object, id: string | null = null) => withUser(u, (tx) => saveRound(tx, u, jobId, id, roundInput.parse(input), TZ));
const read = (u: string, id: string) => withUser(u, (tx) => getJob(tx, id));

describe("求职进度", () => {
  it("moves an application along with its rounds", async () => {
    const u = await createUser();
    const { id } = await job(u, { company: " 星河科技 ", role: "前端", stage: "wish", link: "example.com/jobs/1" });
    expect(await read(u, id)).toMatchObject({ company: "星河科技", stage: "wish", appliedOn: null, link: "https://example.com/jobs/1", rounds: [] });
    expect(() => jobInput.parse({ company: "x", link: "javascript:alert(1)" })).toThrow();

    const first = await round(u, id, { name: "一面", at: clock(3 * DAY) });
    expect(first.stage).toBe("interviewing");
    expect(await read(u, id)).toMatchObject({ stage: "interviewing", appliedOn: localDateKey(new Date(), TZ) });
    expect((await round(u, id, { name: "一面", at: clock(3 * DAY), outcome: "passed" }, first.id)).stage).toBeNull();
    // A round whose time is not settled yet stands last.
    await round(u, id, { name: "三面" });
    const second = await round(u, id, { name: "二面", at: clock(5 * DAY) });
    expect((await read(u, id))!.rounds.map((r) => r.name)).toEqual(["一面", "二面", "三面"]);
    expect((await withUser(u, (tx) => upcomingRounds(tx, 7))).map((r) => [r.company, r.name])).toEqual([["星河科技", "二面"]]);
    expect((await round(u, id, { name: "二面", at: clock(5 * DAY), outcome: "failed" }, second.id)).stage).toBe("rejected");

    // Edits from an outdated page are refused; an application can be moved by hand and deleted.
    const now = (await read(u, id))!;
    await expect(withUser(u, (tx) => updateJob(tx, id, now.version - 1, jobInput.parse({ company: "旧的" }), TZ))).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(u, (tx) => moveJob(tx, id, "offer", TZ));
    expect((await withUser(u, (tx) => listJobs(tx)))[0]).toMatchObject({ stage: "offer", company: "星河科技" });
    await withUser(u, (tx) => deleteJob(tx, id));
    expect(await withUser(u, (tx) => tx`SELECT 1 FROM job_rounds WHERE ${tx.owner()}`)).toHaveLength(0);
  });

  it("belongs to its account only", async () => {
    const [a, b] = [await createUser("a"), await createUser("b")];
    const { id } = await job(a, { company: "星河" });
    const r = await round(a, id, { name: "一面", at: clock(DAY * 2) });
    expect(await read(b, id)).toBeNull();
    expect(await withUser(b, (tx) => listJobs(tx))).toEqual([]);
    await expect(round(b, id, { name: "二面" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(withUser(b, (tx) => reviewRound(tx, b, r.id, { outcome: "passed", questions: "", note: "" }, TZ))).rejects.toMatchObject({ code: "NOT_FOUND" });
    const plan = await withUser(a, (tx) => createPlan(tx, a, { name: "计划", targetRole: "", targetDate: null, dailyGoal: 5, notes: "", topicIds: [] }));
    const other = await job(b, { company: "别家" });
    await expect(withUser(b, (tx) => linkPlan(tx, other.id, plan.id, TZ))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps the plan's target date on the next round, and asks for the 复盘 of rounds instead of the plan's", async () => {
    const u = await createUser();
    const plan = await withUser(u, async (tx) => createPlan(tx, u, { name: "秋招", targetRole: "", targetDate: "2020-01-01", dailyGoal: 5, notes: "", topicIds: [(await ensureTopic(tx, u, "浏览器"))!] }));
    const { id } = await job(u, { company: "星河" });
    const target = async () => (await withUser(u, (tx) => getPlan(tx, plan.id)))!.targetDate;
    const past = await round(u, id, { name: "一面", at: clock(-DAY) });
    await round(u, id, { name: "二面", at: clock(6 * DAY) });
    await withUser(u, (tx) => linkPlan(tx, id, plan.id, TZ));
    expect(await target()).toBe(clock(6 * DAY).slice(0, 10));
    const extra = await round(u, id, { name: "加面", at: clock(4 * DAY) });
    expect(await target()).toBe(clock(4 * DAY).slice(0, 10));
    await withUser(u, (tx) => deleteRound(tx, extra.id, TZ));
    expect(await target()).toBe(clock(6 * DAY).slice(0, 10));

    await withUser(u, (tx) => tx`UPDATE study_plans SET target_date = ${clock(-DAY).slice(0, 10)} WHERE ${tx.owner()}`);
    expect(await withUser(u, (tx) => pendingRetros(tx, TZ))).toEqual([]);
    expect(await withUser(u, (tx) => roundsToReview(tx, TZ))).toEqual([{ roundId: past.id, jobId: id, company: "星河", name: "一面", daysAgo: 1 }]);

    const res = await withUser(u, (tx) => reviewRound(tx, u, past.id, { outcome: "waiting", questions: "事件循环\n虚拟列表怎么做", note: "节奏快" }, TZ));
    expect(res).toMatchObject({ created: 2, existing: 0, stage: null });
    const saved = (await read(u, id))!.rounds.find((r) => r.id === past.id)!;
    expect(saved).toMatchObject({ outcome: "pending", reviewNote: "节奏快", questionIds: res.ids });
    const [q] = await withUser(u, (tx) => tx<{ sourceNote: string; topic: string }[]>`SELECT q.source_note, t.name AS topic FROM questions q JOIN topics t ON t.id = q.topic_id WHERE q.id = ${res.ids[0]}`);
    expect(q.topic).toBe("浏览器");
    expect(q.sourceNote).toContain("「星河 · 一面」面试真题");
    expect(await withUser(u, (tx) => roundsToReview(tx, TZ))).toEqual([]);
    await expect(withUser(u, (tx) => reviewRound(tx, u, past.id, { outcome: "passed", questions: "", note: "" }, TZ))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("reminds a day and an hour before, once each, and again when the time changes", async () => {
    const u = await createUser();
    const { id } = await job(u, { company: "星河" });
    const r = await round(u, id, { name: "一面", at: clock(3 * DAY), place: "3 号会议室", mode: "onsite" });
    const start = (await read(u, id))!.rounds[0].startsAt!.getTime();
    const run = (before: number) => runInterviewReminders(new Date(start - before));
    expect(await run(25 * HOUR)).toBe(0);
    expect(await run(23 * HOUR)).toBe(1);
    expect(await run(22 * HOUR)).toBe(0);
    expect(await run(HOUR / 2)).toBe(1);
    expect(await run(HOUR / 3)).toBe(0);
    const notes = (await withUser(u, (tx) => listNotifications(tx))).rows;
    expect(notes).toHaveLength(2);
    expect(notes.every((n) => n.kind === "interview" && n.href === `/jobs/${id}` && n.title.includes("星河 一面") && n.body.includes("3 号会议室"))).toBe(true);
    expect((await withUser(u, (tx) => reminderSummary(tx, u)))!.title).toContain("星河 一面");

    await round(u, id, { name: "一面", at: clock(4 * DAY) }, r.id);
    expect(await runInterviewReminders(new Date(Date.now() + 3 * DAY + 2 * HOUR))).toBe(1);
    // Cancelled, or written down when it is nearly time: nothing to remind of.
    await round(u, id, { name: "一面", at: clock(5 * DAY), outcome: "cancelled" }, r.id);
    expect(await runInterviewReminders(new Date(Date.now() + 5 * DAY - 2 * HOUR))).toBe(0);
    await round(u, id, { name: "二面", at: clock(20 * HOUR) });
    expect(await runInterviewReminders()).toBe(0);
  });

  it("is in the calendar and in backups", async () => {
    const u = await createUser();
    const plan = await withUser(u, (tx) => createPlan(tx, u, { name: "秋招计划", targetRole: "", targetDate: null, dailyGoal: 5, notes: "", topicIds: [] }));
    const { id } = await job(u, { company: "星河", role: "前端", jd: "负责前端", notes: "内推", appliedOn: "2026-12-01" });
    await withUser(u, (tx) => linkPlan(tx, id, plan.id, TZ));
    await round(u, id, { name: "二面", at: clock(3 * DAY), place: "https://meet.example/1" });
    const past = await round(u, id, { name: "一面", at: clock(-DAY) });
    await withUser(u, (tx) => reviewRound(tx, u, past.id, { outcome: "passed", questions: "闭包", note: "不错" }, TZ));
    const { token } = await withUser(u, (tx) => openCalendar(tx, u));
    const file = (await calendarFeed(token!, "https://zl.example"))!.replace(/\r\n /g, "");
    expect(file).toContain("SUMMARY:星河 二面");
    expect(file).not.toContain("秋招计划");

    const json = await exportBackup(u);
    const v = await createUser("v");
    await withUser(v, (tx) => commitRestore(tx, v, json, randomUUID()));
    const [restored] = await withUser(v, (tx) => listJobs(tx));
    const [q] = await withUser(v, (tx) => tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()}`);
    const [p] = await withUser(v, (tx) => tx<{ id: string }[]>`SELECT id FROM study_plans WHERE ${tx.owner()}`);
    expect(restored).toMatchObject({ company: "星河", role: "前端", jd: "负责前端", notes: "内推", appliedOn: "2026-12-01", planId: p.id, stage: "interviewing" });
    expect(restored.rounds.map((r) => [r.name, r.outcome, r.reviewNote, r.questionIds])).toEqual([["一面", "passed", "不错", [q.id]], ["二面", "pending", "", []]]);
  });
});
