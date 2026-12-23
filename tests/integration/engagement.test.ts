import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { createQuestion } from "@/features/questions/service";
import { buildDailyQueue, createSession, openSessionView, rateItem } from "@/features/practice/service";
import { bumpActivity, checkinMonth, getEngagement, rebuildActivity } from "@/features/engagement/service";
import { listTags, listTopics, mergeTag, mergeTopic } from "@/features/taxonomy/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("daily goal and streaks", () => {
  it("counts ratings per local day and keeps the streak while today is still open", async () => {
    const u = await createUser();
    for (let i = 0; i < 2; i++) await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: `题 ${i}` }));
    const { sessionId } = await withUser(u, async (tx) => createSession(tx, u, "daily", await buildDailyQueue(tx, u, 5), {}));
    for (const it of (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items) {
      await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: it.id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0 }));
    }
    let e = await withUser(u, (tx) => getEngagement(tx, u, 7));
    expect(e).toMatchObject({ today: 2, goal: 10, streak: 1, streakIncludesToday: true });
    expect(e.days).toHaveLength(7);
    expect(e.days.at(-1)).toMatchObject({ count: 2 });

    // Two earlier days in a row, then a gap: the streak counts back from yesterday.
    await withUser(u, async (tx) => {
      const day = 86400_000;
      await tx`DELETE FROM activity_days WHERE ${tx.owner()}`;
      await bumpActivity(tx, u, 3, new Date(tx.now.getTime() - day));
      await bumpActivity(tx, u, 1, new Date(tx.now.getTime() - 2 * day));
      await bumpActivity(tx, u, 5, new Date(tx.now.getTime() - 4 * day));
    });
    e = await withUser(u, (tx) => getEngagement(tx, u, 7));
    expect(e).toMatchObject({ today: 0, streak: 2, streakIncludesToday: false, best: 2, activeDays: 3 });

    // Rebuilding from the logs restores today's two ratings.
    await withUser(u, (tx) => rebuildActivity(tx, u));
    e = await withUser(u, (tx) => getEngagement(tx, u, 7));
    expect(e).toMatchObject({ today: 2, streak: 1 });
  });

  it("rebuilds the activity of an account that predates the table", async () => {
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION }));
    const { sessionId } = await withUser(u, async (tx) => createSession(tx, u, "daily", await buildDailyQueue(tx, u, 5), {}));
    const [it] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: it.id, rating: "hard", requestId: randomUUID(), expectedStateVersion: 0 }));
    await withUser(u, (tx) => tx`DELETE FROM activity_days WHERE ${tx.owner()}`);
    expect(await withUser(u, (tx) => getEngagement(tx, u, 3))).toMatchObject({ today: 1, streak: 1 });
  });
});

describe("休息卡", () => {
  const day = 86400_000;
  async function studiedDaysAgo(u: string, ago: number[]) {
    await withUser(u, async (tx) => {
      for (const n of ago) await bumpActivity(tx, u, 2, new Date(tx.now.getTime() - n * day));
    });
  }

  it("covers the days missed since the last study when there are cards, keeping the streak", async () => {
    const u = await createUser();
    await studiedDaysAgo(u, [5, 4, 3]);
    await withUser(u, (tx) => tx`UPDATE profiles SET rest_cards = 2 WHERE ${tx.owner()}`);
    const e = await withUser(u, (tx) => getEngagement(tx, u, 7));
    expect(e).toMatchObject({ streak: 3, streakIncludesToday: false, restCards: 0, best: 3 });
    expect(e.days.filter((d) => d.rest).length).toBe(2);
    // Settled once: a second visit spends nothing more.
    expect(await withUser(u, (tx) => getEngagement(tx, u, 7))).toMatchObject({ streak: 3, restCards: 0 });
    // Studying today carries on from there.
    await withUser(u, (tx) => bumpActivity(tx, u, 1));
    expect(await withUser(u, (tx) => getEngagement(tx, u, 7))).toMatchObject({ streak: 4, streakIncludesToday: true, best: 4 });
  });

  it("spends nothing when the cards cannot cover the gap, and grants one a week", async () => {
    const u = await createUser();
    await studiedDaysAgo(u, [5, 4, 3]);
    // The first visit of the week grants a card: one card, two missed days → the streak ends.
    const e = await withUser(u, (tx) => getEngagement(tx, u, 7));
    expect(e).toMatchObject({ streak: 0, restCards: 1 });
    expect(e.days.some((d) => d.rest)).toBe(false);
    const [p] = await withUser(u, (tx) => tx<{ restGrantedWeek: string }[]>`SELECT rest_granted_week FROM profiles WHERE ${tx.owner()}`);
    expect(p.restGrantedWeek).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("拾光日历", () => {
  it("reads a month day by day, with the days a card covered and how far back study goes", async () => {
    const u = await createUser();
    expect(await withUser(u, (tx) => checkinMonth(tx, "2026-02"))).toMatchObject({ month: "2026-02", firstMonth: null });
    await withAdmin(async (tx) => {
      for (const [day, count] of [["2025-12-31", 4], ["2026-02-01", 3], ["2026-02-03", 12], ["2026-02-28", 1], ["2026-03-01", 9], ["2026-01-10", 0]] as const)
        await tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u}, ${day}, ${count})`;
      await tx`INSERT INTO rest_days (owner_id, day) VALUES (${u}, '2026-02-02')`;
    }, u);
    const feb = await withUser(u, (tx) => checkinMonth(tx, "2026-02"));
    expect(feb.firstMonth).toBe("2025-12");
    expect(feb.days).toHaveLength(28);
    expect(feb.days.slice(0, 3)).toEqual([{ day: "2026-02-01", count: 3 }, { day: "2026-02-02", count: 0, rest: true }, { day: "2026-02-03", count: 12 }]);
    expect(feb.days.at(-1)).toEqual({ day: "2026-02-28", count: 1 });
    expect((await withUser(u, (tx) => checkinMonth(tx, "2024-02"))).days).toHaveLength(29);
    // Another account's days are not read.
    const other = await createUser("other");
    expect((await withUser(other, (tx) => checkinMonth(tx, "2026-02"))).days.every((d) => d.count === 0 && !d.rest)).toBe(true);
  });
});

describe("merging topics and tags", () => {
  it("moves questions and knowledge, keeps links unique and removes the source", async () => {
    const u = await createUser();
    const other = await createUser("other");
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "A", topic: "网络", tags: ["HTTP", "缓存"] }));
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "B", topic: "计算机网络", tags: ["http"] }));
    const topics = await withUser(u, (tx) => listTopics(tx));
    const src = topics.find((t) => t.name === "网络")!;
    const dst = topics.find((t) => t.name === "计算机网络")!;
    await withUser(u, (tx) => mergeTopic(tx, u, src.id, dst.id));
    const after = await withUser(u, (tx) => listTopics(tx));
    expect(after.map((t) => [t.name, t.questionCount])).toEqual([["计算机网络", 2]]);

    const tags = await withUser(u, (tx) => listTags(tx));
    const cache = tags.find((t) => t.name === "缓存")!;
    const http = tags.find((t) => t.name.toLowerCase() === "http")!;
    await withUser(u, (tx) => mergeTag(tx, u, cache.id, http.id));
    const t2 = await withUser(u, (tx) => listTags(tx));
    expect(t2.map((t) => [t.name.toLowerCase(), t.questionCount])).toEqual([["http", 2]]);

    // Another account's ids are not found.
    await expect(withUser(other, (tx) => mergeTopic(tx, other, dst.id, dst.id + ""))).resolves.toBeUndefined();
    await expect(withUser(other, (tx) => mergeTag(tx, other, http.id, cache.id))).rejects.toThrow("不存在");
  });
});

describe("bulk knowledge operations", () => {
  it("re-files, tags, stars, archives and deletes only the account's own notes", async () => {
    const { bulkUpdate } = await import("@/features/library/bulk");
    const { createKnowledge, getKnowledge, listKnowledge, updateKnowledge } = await import("@/features/knowledge/service");
    const u = await createUser();
    const other = await createUser("other");
    const base = { title: "A", topic: "原专题", summary: "", bodyMd: "正文", sourceUrl: null, sourceNote: null, tags: [] as string[], questionIds: [] as string[] };
    const a = await withUser(u, (tx) => createKnowledge(tx, u, { ...base }));
    const b = await withUser(u, (tx) => createKnowledge(tx, u, { ...base, title: "B", tags: ["旧"] }));
    const x = await withUser(other, (tx) => createKnowledge(tx, other, { ...base, title: "X" }));
    const ids = [a.id, b.id, x.id];
    const run = (change: Parameters<typeof bulkUpdate>[4], list = ids) => withUser(u, (tx) => bulkUpdate(tx, u, "knowledge", list, change));
    expect(await run({ op: "topic", topic: "批量专题" })).toBe(2);
    expect(await run({ op: "addTags", tags: ["新", "旧"] })).toBe(2);
    expect(await run({ op: "removeTags", tags: ["旧"] })).toBe(2);
    expect(await run({ op: "star" })).toBe(2);
    expect(await run({ op: "archive" }, [a.id])).toBe(1);
    const first = (await withUser(u, (tx) => getKnowledge(tx, a.id)))!;
    expect([first.topicName, first.tags.map((t) => t.name), !!first.starredAt, !!first.archivedAt]).toEqual(["批量专题", ["新"], true, true]);
    // An editor opened before the change is told, instead of undoing it.
    await expect(withUser(u, (tx) => updateKnowledge(tx, u, b.id, 1, { ...base, title: "B" }))).rejects.toThrow();
    expect(await run({ op: "delete" })).toBe(2);
    expect((await withUser(u, (tx) => listKnowledge(tx, { status: "archived", page: 1 }))).total).toBe(0);
    const untouched = (await withUser(other, (tx) => getKnowledge(tx, x.id)))!;
    expect([untouched.topicName, untouched.tags.length, untouched.archivedAt]).toEqual(["原专题", 0, null]);
  });
});

describe("bulk question operations", () => {
  it("re-files, tags, stars and archives only the account's own questions", async () => {
    const { bulkUpdate } = await import("@/features/library/bulk");
    const u = await createUser();
    const other = await createUser("other");
    const a = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "A", tags: [] }));
    const b = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "B", tags: ["旧"] }));
    const x = await withUser(other, (tx) => createQuestion(tx, other, { ...QUESTION, prompt: "X" }));
    const ids = [a.id, b.id, x.id];
    expect(await withUser(u, (tx) => bulkUpdate(tx, u, "question", ids, { op: "topic", topic: "批量专题" }))).toBe(2);
    expect(await withUser(u, (tx) => bulkUpdate(tx, u, "question", ids, { op: "addTags", tags: ["新", "旧"] }))).toBe(2);
    expect(await withUser(u, (tx) => bulkUpdate(tx, u, "question", ids, { op: "removeTags", tags: ["旧"] }))).toBe(2);
    expect(await withUser(u, (tx) => bulkUpdate(tx, u, "question", ids, { op: "star" }))).toBe(2);
    expect(await withUser(u, (tx) => bulkUpdate(tx, u, "question", [a.id], { op: "archive" }))).toBe(1);
    const rows = await withUser(u, (tx) => tx<{ prompt: string; topic: string; tags: string; starred: boolean; archived: boolean }[]>`
      SELECT q.prompt, t.name AS topic, (SELECT string_agg(g.name, ',') FROM question_tags qt JOIN tags g ON g.id = qt.tag_id WHERE qt.question_id = q.id) AS tags,
        (q.starred_at IS NOT NULL) AS starred, (q.archived_at IS NOT NULL) AS archived
      FROM questions q LEFT JOIN topics t ON t.id = q.topic_id WHERE ${tx.owner("q")} ORDER BY q.prompt`);
    expect(rows.map((r) => [r.prompt, r.topic, r.tags, !!r.starred, !!r.archived])).toEqual([
      ["A", "批量专题", "新", true, true],
      ["B", "批量专题", "新", true, false],
    ]);
    const [theirs] = await withUser(other, (tx) => tx<{ topicId: string | null }[]>`SELECT topic_id FROM questions WHERE ${tx.owner()}`);
    expect(theirs.topicId).not.toBeNull();
  });
});

describe("undoing a self-rating", () => {
  it("restores the schedule, the wrong-answer book and the session item", async () => {
    const { undoRating } = await import("@/features/practice/service");
    const u = await createUser();
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION }));
    const { sessionId } = await withUser(u, async (tx) => createSession(tx, u, "daily", await buildDailyQueue(tx, u, 5), {}));
    const [it] = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!.items;
    const r = await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: it.id, rating: "again", requestId: randomUUID(), expectedStateVersion: 0 }));
    expect(r.sessionCompleted).toBe(true);
    expect((await withUser(u, (tx) => getEngagement(tx, u, 1))).today).toBe(1);
    const book = await withUser(u, (tx) => tx`SELECT 1 FROM wrong_book WHERE ${tx.owner()}`);
    expect(book).toHaveLength(1);

    const undone = await withUser(u, (tx) => undoRating(tx, u, { sessionId, itemId: it.id }));
    const v = (await withUser(u, (tx) => openSessionView(tx, sessionId)))!;
    expect(v.status).toBe("active");
    expect(v.items[0]).toMatchObject({ status: "pending", rating: null, isNew: true, stateVersion: undone.stateVersion });
    expect(await withUser(u, (tx) => tx`SELECT 1 FROM review_logs WHERE ${tx.owner()}`)).toHaveLength(0);
    expect(await withUser(u, (tx) => tx`SELECT 1 FROM wrong_book WHERE ${tx.owner()}`)).toHaveLength(0);
    expect((await withUser(u, (tx) => getEngagement(tx, u, 1))).today).toBe(0);
    // Rating again works with the new state version; the same rating can't be undone twice.
    await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: it.id, rating: "good", requestId: randomUUID(), expectedStateVersion: undone.stateVersion }));
    await withUser(u, (tx) => undoRating(tx, u, { sessionId, itemId: it.id }));
    await expect(withUser(u, (tx) => undoRating(tx, u, { sessionId, itemId: it.id }))).rejects.toThrow("没有可以撤销");
  });
});

describe("links between knowledge items", () => {
  it("turns [[标题]] into links on save and lists backlinks", async () => {
    const { createKnowledge, getKnowledge, knowledgeBacklinks } = await import("@/features/knowledge/service");
    const { KNOWLEDGE } = await import("./helpers");
    const u = await createUser();
    const target = await withUser(u, (tx) => createKnowledge(tx, u, { ...KNOWLEDGE, title: "TCP 握手" }));
    const src = await withUser(u, (tx) =>
      createKnowledge(tx, u, { ...KNOWLEDGE, title: "HTTP", bodyMd: "依赖 [[tcp 握手]]，见 [[不存在]]。\n\n```\n[[TCP 握手]]\n```" }),
    );
    const k = (await withUser(u, (tx) => getKnowledge(tx, src.id)))!;
    expect(k.bodyMd).toBe(`依赖 [tcp 握手](/knowledge/${target.id})，见 [[不存在]]。\n\n\`\`\`\n[[TCP 握手]]\n\`\`\``);
    expect((await withUser(u, (tx) => knowledgeBacklinks(tx, target.id))).map((b) => b.title)).toEqual(["HTTP"]);
  });
});

describe("deleting an account", () => {
  it("removes only the current account and everything it owns", async () => {
    const { withAdmin } = await import("@/lib/db");
    const u = await createUser();
    const other = await createUser("other");
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION }));
    await withUser(other, (tx) => createQuestion(tx, other, { ...QUESTION }));
    await withUser(u, async (tx) => {
      if (tx.dialect === "postgres") await tx`SELECT app.delete_current_account()`;
      else await tx`DELETE FROM users WHERE id = ${u}`;
    });
    const users = await withAdmin((tx) => tx<{ id: string }[]>`SELECT id FROM users`);
    expect(users.map((r) => r.id)).toEqual([other]);
    expect(await withUser(other, (tx) => tx`SELECT 1 FROM questions WHERE ${tx.owner()}`)).toHaveLength(1);
    expect(await withAdmin((tx) => tx`SELECT 1 FROM questions WHERE owner_id = ${u}`, u)).toHaveLength(0);
  });
});
