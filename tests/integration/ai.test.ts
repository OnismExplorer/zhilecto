import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { DEFAULT_HOURLY_LIMIT, finishAiUsage, limitsOf, reserveAiUsage } from "@/features/ai/usage";
import { saveSiteLimits, saveUserLimits, usageReport } from "@/features/ai/usage-report";
import { acceptDraft, createDraft, discardDraft, listDrafts } from "@/features/ai/service";
import { createQuestion } from "@/features/questions/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("AI drafts", () => {
  it("creates questions only on confirmation, with the user's edits; drafts are single-use", async () => {
    const u = await createUser();
    const payload = { questions: [{ prompt: "P1", key_points_md: "- k", answer_md: "A1", topic: "网络", tags: ["HTTP"], difficulty: "easy" }] };
    const d = await withUser(u, (tx) => createDraft(tx, u, { kind: "split", title: "拆题", payload, model: "claude-opus-5-5" }));
    const [draft] = await withUser(u, (tx) => listDrafts(tx));
    expect(draft.payload).toEqual(payload);
    const res = await withUser(u, (tx) =>
      acceptDraft(tx, u, d.id, 1, [
        { include: true, data: { prompt: "P1（改）", keyPointsMd: "- k", answerMd: "A1", topic: "网络", tags: ["HTTP"], difficulty: "easy", sourceNote: "AI 拆题" } },
        { include: false, data: {} },
      ]),
    );
    expect(res).toEqual({ created: 1, updated: 0 });
    const rows = await withUser(u, (tx) => tx<{ prompt: string }[]>`SELECT prompt FROM questions WHERE ${tx.owner()}`);
    expect(rows.map((r) => r.prompt)).toEqual(["P1（改）"]);
    await expect(withUser(u, (tx) => acceptDraft(tx, u, d.id, 2, []))).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(withUser(u, (tx) => discardDraft(tx, d.id, 2))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("applies classification suggestions only to the account's own questions", async () => {
    const u = await createUser();
    const other = await createUser("other");
    const { id: mine } = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, topic: "", tags: [] }));
    const { id: theirs } = await withUser(other, (tx) => createQuestion(tx, other, { ...QUESTION, topic: "", tags: [] }));
    const d = await withUser(u, (tx) => createDraft(tx, u, { kind: "classify", title: "分类", payload: { items: [] }, model: "m" }));
    const res = await withUser(u, (tx) =>
      acceptDraft(tx, u, d.id, 1, [
        { id: mine, include: true, topic: "网络", tags: ["HTTP"] },
        { id: theirs, include: true, topic: "劫持", tags: ["x"] },
      ]),
    );
    expect(res.updated).toBe(1);
    const [t] = await withUser(other, (tx) => tx<{ topicId: string | null }[]>`SELECT topic_id FROM questions WHERE ${tx.owner()}`);
    expect(t.topicId).toBeNull();
  });

  it("counts every kind of call toward the hourly limit", async () => {
    const u = await createUser();
    const caller = { limits: { hourly: DEFAULT_HOURLY_LIMIT, daily: null }, shared: false };
    await withUser(u, async (tx) => {
      await reserveAiUsage(tx, "split", caller);
      for (let i = 0; i < DEFAULT_HOURLY_LIMIT - 2; i++) await reserveAiUsage(tx, "grade", caller);
    });
    await withUser(u, (tx) => reserveAiUsage(tx, "grade", caller));
    await expect(withUser(u, (tx) => reserveAiUsage(tx, "grade", caller))).rejects.toMatchObject({ code: "LIMIT" });
    // Usage is private to the account.
    const other = await createUser("other");
    await withUser(other, (tx) => reserveAiUsage(tx, "grade", caller));
  });
});

describe("AI usage and limits", () => {
  const admin = async () => {
    const id = await createUser("admin");
    await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${id})`);
    return id;
  };

  it("limits the shared model by the day, and an account by its own limits", async () => {
    const a = await admin();
    const u = await createUser();
    const limits = () => withAdmin((tx) => limitsOf(tx, u));
    expect(await limits()).toEqual({ hourly: 30, daily: null });
    await expect(saveSiteLimits(u, { hourly: 5, daily: 2 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await saveSiteLimits(a, { hourly: 5, daily: 2 });
    expect(await limits()).toEqual({ hourly: 5, daily: 2 });
    const reserve = async (shared: boolean) => { const l = await limits(); return withUser(u, (tx) => reserveAiUsage(tx, "grade", { limits: l, shared })); };
    await reserve(true);
    await reserve(true);
    await expect(reserve(true)).rejects.toThrow("每天最多使用 2 次");
    // The daily limit is about the shared model only.
    await reserve(false);
    await saveUserLimits(a, u, { hourly: 3, daily: 10 });
    expect(await limits()).toEqual({ hourly: 3, daily: 10 });
    await expect(reserve(true)).rejects.toThrow("每小时最多使用 3 次");
    await saveUserLimits(a, u, { hourly: null, daily: null });
    expect(await limits()).toEqual({ hourly: 5, daily: 2 });
    await expect(saveSiteLimits(a, { hourly: 0, daily: null })).rejects.toThrow();
  });

  it("reports calls, tokens and failures by day, account, model and feature", async () => {
    const a = await admin();
    const u = await createUser("learner");
    const caller = { limits: { hourly: 100, daily: null }, shared: true };
    const [x] = await withUser(u, (tx) => reserveAiUsage(tx, "grade", caller));
    await finishAiUsage(u, { id: x }, { ok: true, model: "m1", inputTokens: 1200, outputTokens: 300 });
    const [y] = await withUser(u, (tx) => reserveAiUsage(tx, "split", { ...caller, shared: false }));
    await finishAiUsage(u, { id: y }, { ok: false, model: "m2" });
    // Someone else cannot complete it.
    await finishAiUsage(a, { id: x }, { ok: false, model: "stolen" });
    const ref = "00000000-0000-4000-8000-00000000000a";
    await withUser(a, (tx) => reserveAiUsage(tx, "prompt_coding", caller, { count: 2, refId: ref }));
    await finishAiUsage(a, { refId: ref }, { ok: true, model: "m1", inputTokens: 10, outputTokens: 5 });

    const r = await usageReport(a, 7);
    expect(r.total).toEqual({ calls: 4, shared: 3, failed: 1, input: 1210, output: 305, users: 2 });
    expect(r.days).toHaveLength(7);
    expect(r.days.at(-1)).toMatchObject({ calls: 4, shared: 3, own: 1 });
    expect(r.users.map((x) => [x.email.split("-")[0], x.calls]).sort()).toEqual([["admin", 2], ["learner", 2]]);
    expect(Object.fromEntries(r.models.map((m) => [m.model, m.calls]))).toEqual({ m1: 2, m2: 1, 未记录: 1 });
    expect(Object.fromEntries(r.features.map((f) => [f.label, f.calls]))).toEqual({ 答案评测: 1, 拆题: 1, "AI 编程评测": 2 });
    await expect(usageReport(u, 7)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("objective AI drafts", () => {
  it("adds choice, judge and blank questions with their answer keys", async () => {
    const u = await createUser();
    const d = await withUser(u, (tx) => createDraft(tx, u, { kind: "split", title: "拆题", payload: { questions: [] }, model: "m" }));
    const base = { keyPointsMd: "", answerMd: "", topic: "网络", tags: [], difficulty: "easy", sourceNote: "AI 拆题" };
    const res = await withUser(u, (tx) =>
      acceptDraft(tx, u, d.id, 1, [
        { include: true, data: { ...base, type: "single", prompt: "304 表示？", options: [{ id: "a", md: "OK" }, { id: "b", md: "Not Modified" }], answerKey: { correct: "b" } } },
        { include: true, data: { ...base, type: "judge", prompt: "TCP 三次握手。", answerKey: { correct: true } } },
        { include: true, data: { ...base, type: "blank", prompt: "强缓存 ___", answerKey: { blanks: [["Cache-Control"]], ordered: true, caseSensitive: false } } },
      ]),
    );
    expect(res.created).toBe(3);
    const rows = await withUser(u, (tx) => tx<{ type: string; answerMd: string }[]>`SELECT type, answer_md FROM questions WHERE ${tx.owner()} ORDER BY type`);
    expect(rows).toEqual([
      { type: "blank", answerMd: "参考答案：（1）Cache-Control" },
      { type: "judge", answerMd: "正确答案：正确" },
      { type: "single", answerMd: "正确答案：B" },
    ]);
  });
});
