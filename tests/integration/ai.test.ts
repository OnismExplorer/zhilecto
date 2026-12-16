import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { acceptDraft, AI_HOURLY_LIMIT, reserveAiUsage, createDraft, discardDraft, listDrafts } from "@/features/ai/service";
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

  it("counts answer grading toward the hourly limit together with drafts", async () => {
    const u = await createUser();
    await withUser(u, async (tx) => {
      await reserveAiUsage(tx, "draft");
      await createDraft(tx, u, { kind: "classify", title: "分类", payload: { items: [] }, model: "m" });
      for (let i = 0; i < AI_HOURLY_LIMIT - 2; i++) await reserveAiUsage(tx, "grade");
    });
    await withUser(u, (tx) => reserveAiUsage(tx, "grade"));
    await expect(withUser(u, (tx) => reserveAiUsage(tx, "grade"))).rejects.toMatchObject({ code: "VALIDATION" });
    // Usage is private to the account.
    const other = await createUser("other");
    await withUser(other, (tx) => reserveAiUsage(tx, "grade"));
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
