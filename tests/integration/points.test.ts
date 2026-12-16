import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { createQuestion } from "@/features/questions/service";
import { createBank, listBankQuestions, saveBankQuestion, setBankOfficial } from "@/features/banks/service";
import { award, awardsSince, pointBalance, pointLedger, pointsView, redeem, settleDailyPoints, sunnyWeeks, wear } from "@/features/points/service";
import { approveContribution, contribute, listMyContributions, listPending, rejectContribution, withdrawContribution } from "@/features/contributions/service";
import type { Engagement } from "@/features/engagement/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const engagement = (over: Partial<Engagement>): Engagement => ({
  goal: 10,
  today: 0,
  streak: 0,
  streakIncludesToday: false,
  best: 0,
  activeDays: 0,
  restCards: 0,
  days: [{ day: "2026-11-19", count: 0 }],
  ...over,
});

describe("points", () => {
  it("awards a reason once per reference, and settles the day's goal and streak milestones", async () => {
    const u = await createUser();
    expect(await withUser(u, (tx) => award(tx, u, "goal", "2026-11-18", 1))).toBe(true);
    expect(await withUser(u, (tx) => award(tx, u, "goal", "2026-11-18", 1))).toBe(false);
    await withUser(u, (tx) => settleDailyPoints(tx, u, engagement({ today: 12, streak: 8 })));
    await withUser(u, (tx) => settleDailyPoints(tx, u, engagement({ today: 15, streak: 8 })));
    // 1 (yesterday) + 2 (today's goal) + 5 (7-day streak), each once.
    expect(await withUser(u, (tx) => pointBalance(tx, u))).toBe(8);
  });

  it("adds a bloom (twice the goal) and a sunny week, once each, and tells what was earned since", async () => {
    const u = await createUser();
    const since: Date = await withUser(u, async (tx) => tx.now);
    // Monday 2026-11-16 to Sunday 2026-11-22 all studied; today is that Sunday, in bloom.
    const days = Array.from({ length: 14 }, (_, i) => {
      const day = new Date(Date.UTC(2026, 10, 9 + i)).toISOString().slice(0, 10);
      return { day, count: i >= 7 ? 3 : i % 2 };
    });
    days[13].count = 20;
    expect(sunnyWeeks(days)).toEqual(["2026-11-16"]);
    const e = engagement({ today: 20, streak: 7, streakIncludesToday: true, days });
    await withUser(u, (tx) => settleDailyPoints(tx, u, e));
    await withUser(u, (tx) => settleDailyPoints(tx, u, e));
    // 2 (goal) + 1 (bloom) + 5 (sunny week) + 5 (7-day streak).
    expect(await withUser(u, (tx) => pointBalance(tx, u))).toBe(13);
    const earned = await withUser(u, (tx) => awardsSince(tx, u, new Date(since.getTime() - 1)));
    expect(earned.map((r) => r.reason).sort()).toEqual(["bloom", "goal", "streak", "sunny_week"]);
    // A week with a day missed is not sunny; nor is this week before its Sunday.
    days[8].count = 0;
    expect(sunnyWeeks(days)).toEqual([]);
    expect(sunnyWeeks(days.slice(0, 12))).toEqual([]);
  });

  it("buys and wears a glass and a plant, one of each kind at a time", async () => {
    const u = await createUser();
    await withUser(u, (tx) => award(tx, u, "test", "grant", 200));
    await withUser(u, (tx) => redeem(tx, u, "glass:tea"));
    await withUser(u, (tx) => redeem(tx, u, "plant:plum"));
    let v = await withUser(u, (tx) => pointsView(tx, u));
    expect(v.worn).toMatchObject({ glass_skin: "tea", plant_kind: "plum", card_theme: "", avatar_frame: "" });
    expect(v.balance).toBe(200 - 50 - 60);
    await withUser(u, (tx) => wear(tx, u, "glass_skin", ""));
    await expect(withUser(u, (tx) => wear(tx, u, "glass_skin", "galaxy"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(withUser(u, (tx) => wear(tx, u, "plant_kind", "cactus"))).rejects.toMatchObject({ code: "VALIDATION" });
    v = await withUser(u, (tx) => pointsView(tx, u));
    expect(v.worn).toMatchObject({ glass_skin: "", plant_kind: "plum" });
  });

  it("buys rest cards up to the cap and themes once, wears what is owned, never below zero", async () => {
    const u = await createUser();
    await expect(withUser(u, (tx) => redeem(tx, u, "rest_card"))).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(u, (tx) => award(tx, u, "test", "grant", 500));
    await withUser(u, (tx) => redeem(tx, u, "theme:dusk"));
    let v = await withUser(u, (tx) => pointsView(tx, u));
    expect(v).toMatchObject({ balance: 440, unlocked: ["theme:dusk"], worn: { card_theme: "dusk" } });
    await expect(withUser(u, (tx) => redeem(tx, u, "theme:dusk"))).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(u, (tx) => wear(tx, u, "card_theme", ""));
    await expect(withUser(u, (tx) => wear(tx, u, "card_theme", "night"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    for (let i = 0; i < 5; i++) await withUser(u, (tx) => redeem(tx, u, "rest_card"));
    await expect(withUser(u, (tx) => redeem(tx, u, "rest_card"))).rejects.toMatchObject({ code: "CONFLICT" });
    v = await withUser(u, (tx) => pointsView(tx, u));
    expect(v).toMatchObject({ restCards: 5, worn: { card_theme: "" }, balance: 440 - 5 * 30 });
  });
});

describe("积分明细", () => {
  it("pages income or spending within local days, with the range's totals", async () => {
    const u = await createUser();
    const at = (iso: string) => new Date(iso);
    // Shanghai is UTC+8: 2026-11-30T16:30Z is already 12-01 there.
    const lines: [number, string, string | null, Date][] = [
      [20, "contribution", "c1", at("2026-11-10T02:00:00Z")],
      [-30, "redeem:rest_card", null, at("2026-11-20T02:00:00Z")],
      [1, "goal", "2026-12-01", at("2026-11-30T16:30:00Z")],
      [5, "streak", "streak-7", at("2026-12-02T02:00:00Z")],
      [-60, "redeem:theme:dusk", null, at("2026-12-03T02:00:00Z")],
      [2, "weekly_share", "2026-W49", at("2026-12-04T02:00:00Z")],
    ];
    await withAdmin(async (tx) => {
      for (const [delta, reason, ref, createdAt] of lines) await tx`INSERT INTO point_ledger (owner_id, delta, reason, ref, created_at) VALUES (${u}, ${delta}, ${reason}, ${ref}, ${createdAt})`;
    }, u);
    const read = (q: Partial<Parameters<typeof pointLedger>[3]>) =>
      withUser(u, (tx) => pointLedger(tx, u, "Asia/Shanghai", { kind: "all", from: null, to: null, page: 1, pageSize: 10, ...q }));

    let p = await read({});
    expect(p).toMatchObject({ total: 6, income: 28, expense: 90, incomeCount: 4, expenseCount: 2 });
    expect(p.rows.map((r) => r.delta)).toEqual([2, -60, 5, 1, -30, 20]);

    p = await read({ kind: "out" });
    expect(p.total).toBe(2);
    expect(p.rows.map((r) => r.delta)).toEqual([-60, -30]);

    // December in local days: the goal recorded at 16:30 UTC on 11-30 belongs to it.
    p = await read({ from: "2026-12-01", to: "2026-12-31" });
    expect(p).toMatchObject({ total: 4, income: 8, expense: 60 });
    p = await read({ kind: "in", from: "2026-12-01", to: "2026-12-02" });
    expect(p.rows.map((r) => r.reason)).toEqual(["streak", "goal"]);

    // Pages of two, newest first; the totals stay those of the whole range.
    const second = await read({ page: 2, pageSize: 2 });
    expect(second.rows.map((r) => r.delta)).toEqual([5, 1]);
    expect(second).toMatchObject({ total: 6, income: 28 });
    expect((await read({ page: 4, pageSize: 2 })).rows).toEqual([]);
  });
});

describe("contributions to official banks", () => {
  async function setup() {
    const admin = await createUser("admin");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
    const bank = await withUser(admin, (tx) => createBank(tx, admin, { name: "前端基础", description: "" }));
    await withUser(admin, (tx) => setBankOfficial(tx, bank.id, { official: true, category: "前端" }));
    const ordinary = await withUser(admin, (tx) => createBank(tx, admin, { name: "私人", description: "" }));
    const author = await createUser("author");
    const q = await withUser(author, (tx) => createQuestion(tx, author, { ...QUESTION, prompt: "事件循环的执行顺序是什么？", topic: "JavaScript", tags: ["事件循环"] }));
    return { admin, author, bankId: bank.id, ordinaryId: ordinary.id, questionId: q.id };
  }

  it("takes a question once per bank, only for official banks, and can be withdrawn", async () => {
    const { author, bankId, ordinaryId, questionId } = await setup();
    await expect(withUser(author, (tx) => contribute(tx, author, { questionId, bankId: ordinaryId, note: "" }))).rejects.toMatchObject({ code: "NOT_FOUND" });
    const c = await withUser(author, (tx) => contribute(tx, author, { questionId, bankId, note: "来自面经" }));
    await expect(withUser(author, (tx) => contribute(tx, author, { questionId, bankId, note: "" }))).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(author, (tx) => withdrawContribution(tx, c.id));
    expect((await withUser(author, (tx) => listMyContributions(tx)))[0]).toMatchObject({ status: "withdrawn", prompt: "事件循环的执行顺序是什么？" });
    // Withdrawn: it can be offered again.
    await withUser(author, (tx) => contribute(tx, author, { questionId, bankId, note: "" }));
    // Others never see someone's contributions.
    const other = await createUser("other");
    expect(await withUser(other, (tx) => listMyContributions(tx))).toEqual([]);
  });

  it("approving adds the question to the bank, credited, and pays the author (the first one twice)", async () => {
    const { admin, author, bankId, questionId } = await setup();
    const c = await withUser(author, (tx) => contribute(tx, author, { questionId, bankId, note: "" }));
    const pending = await withAdmin((tx) => listPending(tx));
    expect(pending).toEqual([expect.objectContaining({ id: c.id, bankName: "前端基础", contributor: expect.any(String) })]);
    const res = await withAdmin((tx) => approveContribution(tx, admin, c.id, "收录了"));
    expect(res.points).toBe(30);
    const inBank = await withUser(admin, (tx) => listBankQuestions(tx, bankId));
    expect(inBank).toEqual([expect.objectContaining({ prompt: "事件循环的执行顺序是什么？", topicName: "JavaScript", tagNames: ["事件循环"] })]);
    const [credited] = await withAdmin((tx) => tx<{ contributedBy: string }[]>`SELECT contributed_by FROM bank_questions WHERE id = ${res.bankQuestionId}`);
    expect(credited.contributedBy).toBe(author);
    expect(await withUser(author, (tx) => pointBalance(tx, author))).toBe(30);
    expect((await withUser(author, (tx) => listMyContributions(tx)))[0]).toMatchObject({ status: "approved", points: 30, reviewNote: "收录了" });
    await expect(withAdmin((tx) => approveContribution(tx, admin, c.id))).rejects.toMatchObject({ code: "CONFLICT" });

    // A second one: no first-time bonus.
    const q2 = await withUser(author, (tx) => createQuestion(tx, author, { ...QUESTION, prompt: "闭包是什么？" }));
    const c2 = await withUser(author, (tx) => contribute(tx, author, { questionId: q2.id, bankId, note: "" }));
    expect((await withAdmin((tx) => approveContribution(tx, admin, c2.id))).points).toBe(20);
    expect(await withUser(author, (tx) => pointBalance(tx, author))).toBe(50);
  });

  it("returns a contribution only with a reason, and warns about a similar question in the bank", async () => {
    const { admin, author, bankId, questionId } = await setup();
    await withUser(admin, (tx) => saveBankQuestion(tx, bankId, { type: "essay", options: null, answerKey: null, prompt: "事件循环的执行顺序是什么？请说明", keyPointsMd: "", answerMd: "答案", pitfallsMd: "", difficulty: "medium", topicName: "", tagNames: [] }));
    const c = await withUser(author, (tx) => contribute(tx, author, { questionId, bankId, note: "" }));
    const [p] = await withAdmin((tx) => listPending(tx));
    expect(p.similar).toEqual(["事件循环的执行顺序是什么？请说明"]);
    await expect(withAdmin((tx) => rejectContribution(tx, admin, c.id, " "))).rejects.toMatchObject({ code: "VALIDATION" });
    await withAdmin((tx) => rejectContribution(tx, admin, c.id, "题库里已有这道题"));
    expect((await withUser(author, (tx) => listMyContributions(tx)))[0]).toMatchObject({ status: "rejected", reviewNote: "题库里已有这道题", points: 0 });
    expect(await withUser(author, (tx) => pointBalance(tx, author))).toBe(0);
  });
});
