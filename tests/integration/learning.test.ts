import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createKnowledge, listKnowledge } from "@/features/knowledge/service";
import { parseKnowledgeFilters } from "@/features/knowledge/filters";
import { knowledgeCounts, knowledgeQueue, quickReviewItems, queueKnowledgeCard, rateKnowledgeCard } from "@/features/knowledge/review-service";
import { parseQuestionFilters } from "@/features/questions/filters";
import { createQuestion, listQuestions, setQuestionStarred } from "@/features/questions/service";
import { buildCustomQueue, buildDailyQueue, createSession, openSessionView, rateItem } from "@/features/practice/service";
import { createPlan, getPlan, planProgress, updatePlan } from "@/features/plans/service";
import { dailyActivity, topicStats } from "@/features/insights/service";
import { createUser, KNOWLEDGE, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const q = (prompt: string, extra: Partial<typeof QUESTION> = {}) => ({ ...QUESTION, prompt, ...extra });

describe("search", () => {
  it("matches every keyword in any field, ranks prompt hits first, and falls back to partial matches", async () => {
    const u = await createUser();
    await withUser(u, async (tx) => {
      await createQuestion(tx, u, q("协商缓存如何工作？", { answerMd: "ETag 与强缓存的关系" }));
      await createQuestion(tx, u, q("强缓存和协商缓存的区别", { answerMd: "Cache-Control" }));
      await createQuestion(tx, u, q("TCP 三次握手", { answerMd: "SYN" }));
    });
    const list = await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q: "强缓存与协商缓存的区别" })));
    expect(list.terms).toEqual(["强缓存", "协商", "缓存", "区别"]);
    expect(list.partial).toBe(false);
    expect(list.items.map((i) => i.prompt)).toEqual(["强缓存和协商缓存的区别"]);

    const both = await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q: "协商 强缓存" })));
    // Both contain both terms; the one with both in the prompt ranks first.
    expect(both.items.map((i) => i.prompt)).toEqual(["强缓存和协商缓存的区别", "协商缓存如何工作？"]);

    const partial = await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q: "握手 量子" })));
    expect(partial.partial).toBe(true);
    expect(partial.items.map((i) => i.prompt)).toEqual(["TCP 三次握手"]);
    // The prompt shows the hit: no snippet.
    expect(partial.items[0].match).toBeNull();
  });

  it("shows where a hit lies when the list does not show it (answer, key points, knowledge body)", async () => {
    const u = await createUser();
    await withUser(u, async (tx) => {
      await createQuestion(tx, u, q("HTTP 缓存怎么设计", { answerMd: "先看 **Cache-Control**，再用 ETag 做协商。" }));
      await createKnowledge(tx, u, { ...KNOWLEDGE, title: "浏览器缓存", summary: "强缓存与协商缓存", bodyMd: "## 细节\n\n响应头 `ETag` 由服务器生成。" });
    });
    const questions = await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ q: "缓存 etag" })));
    expect(questions.items[0].match).toEqual({ label: "答案", text: "先看 Cache-Control，再用 ETag 做协商。" });
    const knowledge = await withUser(u, (tx) => listKnowledge(tx, parseKnowledgeFilters({ q: "etag" })));
    expect(knowledge.items[0].match).toEqual({ label: "正文", text: "细节 响应头 ETag 由服务器生成。" });
  });
});

describe("favorites", () => {
  it("filters and practises starred questions without changing their content version", async () => {
    const u = await createUser();
    const ids = await withUser(u, async (tx) => [
      (await createQuestion(tx, u, q("A"))).id,
      (await createQuestion(tx, u, q("B"))).id,
    ]);
    await withUser(u, (tx) => setQuestionStarred(tx, ids[1], true));
    const list = await withUser(u, (tx) => listQuestions(tx, parseQuestionFilters({ starred: "1" })));
    expect(list.items.map((i) => i.id)).toEqual([ids[1]]);
    const [row] = await withUser(u, (tx) => tx<{ version: number }[]>`SELECT version FROM questions WHERE ${tx.owner()} AND id = ${ids[1]}`);
    expect(row.version).toBe(1);
    const { page: _p, sort: _s, ...filters } = parseQuestionFilters({ starred: "1" });
    expect(await withUser(u, (tx) => buildCustomQueue(tx, filters, 10))).toEqual([ids[1]]);
    const other = await createUser("other");
    await expect(withUser(other, (tx) => setQuestionStarred(tx, ids[0], true))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("knowledge review cards", () => {
  it("queues new and due cards, rates idempotently and hides rated cards until due", async () => {
    const u = await createUser();
    const { id: k1 } = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "K1" }));
    const { id: k2 } = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "K2" }));
    const queue = await withUser(u, (tx) => knowledgeQueue(tx));
    expect(queue.map((c) => c.id)).toEqual([k1, k2]);
    expect(queue[0].previews.again).toBe(600);

    const requestId = randomUUID();
    const rate = () => withUser(u, (tx) => rateKnowledgeCard(tx, u, { knowledgeId: k1, rating: "good", requestId, expectedStateVersion: 0 }));
    const first = await rate();
    expect(first.replayed).toBe(false);
    expect(await rate()).toMatchObject({ replayed: true, stateVersion: first.stateVersion });
    const [logs] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_review_logs WHERE ${tx.owner()}`);
    expect(logs.n).toBe(1);
    expect((await withUser(u, (tx) => knowledgeQueue(tx))).map((c) => c.id)).toEqual([k2]);
    expect(await withUser(u, (tx) => knowledgeCounts(tx))).toEqual({ due: 0, fresh: 1 });

    // A stale version (rated elsewhere) is refused; "queue for review" makes it due now.
    await expect(
      withUser(u, (tx) => rateKnowledgeCard(tx, u, { knowledgeId: k1, rating: "again", requestId: randomUUID(), expectedStateVersion: 0 })),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(u, (tx) => queueKnowledgeCard(tx, u, k1));
    expect((await withUser(u, (tx) => knowledgeQueue(tx))).map((c) => c.id)).toEqual([k1, k2]);
    expect((await withUser(u, (tx) => quickReviewItems(tx)))[0].id).toBe(k1);
  });
});

describe("study plans and overview", () => {
  it("derives plan progress and topic statistics from real ratings", async () => {
    const u = await createUser();
    const [a, b] = await withUser(u, async (tx) => [
      (await createQuestion(tx, u, q("网络题 1", { topic: "网络" }))).id,
      (await createQuestion(tx, u, q("网络题 2", { topic: "网络" }))).id,
      (await createQuestion(tx, u, q("JS 题", { topic: "JavaScript" }))).id,
    ]);
    const [net] = await withUser(u, (tx) => tx<{ id: string }[]>`SELECT id FROM topics WHERE ${tx.owner()} AND name = '网络'`);
    const { id: planId } = await withUser(u, (tx) =>
      createPlan(tx, u, { name: "冲刺", targetRole: "前端", targetDate: "2099-01-01", dailyGoal: 2, notes: "", topicIds: [net.id] }),
    );
    const { sessionId } = await withUser(u, async (tx) => createSession(tx, u, "daily", await buildDailyQueue(tx, u, 3), {}));
    const items = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    for (const it of items) {
      await withUser(u, (tx) =>
        rateItem(tx, u, { sessionId, itemId: it.id, rating: it.questionId === a ? "again" : "good", requestId: randomUUID(), expectedStateVersion: 0 }),
      );
    }
    const progress = await withUser(u, async (tx) => planProgress(tx, (await getPlan(tx, planId))!, "Asia/Shanghai"));
    expect(progress).toMatchObject({ questions: 2, reviewed: 2, ratedToday: 2, dailyGoal: 2 });
    expect(progress.daysLeft).toBeGreaterThan(0);
    expect(items.map((i) => i.questionId)).toContain(b);

    const stats = await withUser(u, (tx) => topicStats(tx));
    expect(stats.find((s) => s.name === "网络")).toMatchObject({ again: 1, good: 1, questions: 2 });
    const days = await withUser(u, (tx) => dailyActivity(tx, "Asia/Shanghai", 7));
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toMatchObject({ again: 1, good: 2 });

    await expect(
      withUser(u, (tx) => updatePlan(tx, u, planId, 99, { name: "x", targetRole: "", targetDate: null, dailyGoal: 1, notes: "", topicIds: [net.id] })),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
