import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createQuestion, resetProgress, setArchived } from "@/features/questions/service";
import {
  buildDailyQueue,
  createSession,
  getTodayOverview,
  openSessionView,
  rateItem,
  skipItem,
} from "@/features/practice/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

async function seedQuestions(owner: string, n: number) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const { id } = await withUser(owner, async (tx) => {
      const created = await createQuestion(tx, owner, { ...QUESTION, prompt: `第 ${i + 1} 题` });
      // PG 时间戳转成 JS Date 后只有毫秒精度；显式设置测试顺序，不假设连续事务必然跨毫秒。
      await tx`UPDATE questions SET created_at = ${new Date(Date.UTC(2026, 0, 1) + i * 1000)} WHERE ${tx.owner()} AND id = ${created.id}`;
      return created;
    });
    ids.push(id);
  }
  return ids;
}

async function startDaily(owner: string, size: number) {
  return withUser(owner, async (tx) => createSession(tx, owner, "daily", await buildDailyQueue(tx, owner, size), {}));
}

async function view(owner: string, sessionId: string) {
  return (await withUser(owner, (tx) => openSessionView(tx, sessionId)))!;
}

const logCount = async (owner: string) =>
  (await withUser(owner, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE ${tx.owner()}`))[0].n;

describe("self-rating", () => {
  it("writes one log, schedules the question and completes the session atomically", async () => {
    const u = await createUser();
    await seedQuestions(u, 1);
    const { sessionId } = await startDaily(u, 3);
    const [item] = (await view(u, sessionId)).items;
    const res = await withUser(u, (tx) =>
      rateItem(tx, u, { sessionId, itemId: item.id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0 }),
    );
    expect(res.sessionCompleted).toBe(true);
    expect(res.stateVersion).toBe(1);
    const [state] = await withUser(u, (tx) => tx`SELECT familiar_streak, review_count, due_at, last_reviewed_at FROM review_states WHERE ${tx.owner()}`);
    expect(state.familiarStreak).toBe(1);
    expect(state.dueAt.getTime() - state.lastReviewedAt.getTime()).toBe(86400_000);
    const v = await view(u, sessionId);
    expect(v.status).toBe("completed");
    expect(v.items[0].status).toBe("rated");
    expect(await logCount(u)).toBe(1);
  });

  it("is idempotent for the same request id, including concurrent retries", async () => {
    const u = await createUser();
    await seedQuestions(u, 2);
    const { sessionId } = await startDaily(u, 5);
    const [item] = (await view(u, sessionId)).items;
    const input = { sessionId, itemId: item.id, rating: "hard" as const, requestId: randomUUID(), expectedStateVersion: 0 };
    const [a, b] = await Promise.all([withUser(u, (tx) => rateItem(tx, u, input)), withUser(u, (tx) => rateItem(tx, u, input))]);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    const again = await withUser(u, (tx) => rateItem(tx, u, input));
    expect(again.replayed).toBe(true);
    expect(again.nextDueAt.getTime()).toBe(a.nextDueAt.getTime());
    expect(await logCount(u)).toBe(1);
    const [state] = await withUser(u, (tx) => tx`SELECT review_count, version FROM review_states WHERE ${tx.owner()}`);
    expect(state).toEqual({ reviewCount: 1, version: 1 });
  });

  it("rejects a second rating for the same session item with a new request id", async () => {
    const u = await createUser();
    await seedQuestions(u, 2);
    const { sessionId } = await startDaily(u, 5);
    const [item] = (await view(u, sessionId)).items;
    await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: item.id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0 }));
    const err = await withUser(u, (tx) =>
      rateItem(tx, u, { sessionId, itemId: item.id, rating: "again", requestId: randomUUID(), expectedStateVersion: 1 }),
    ).catch((e) => e);
    expect(err.extra.reason).toBe("ALREADY_RATED");
    expect(await logCount(u)).toBe(1);
  });

  it("detects a stale review-state version (another device rated first) and writes nothing", async () => {
    const u = await createUser();
    const [qid] = await seedQuestions(u, 1);
    const { sessionId } = await startDaily(u, 3);
    const [item] = (await view(u, sessionId)).items;
    // Simulate another device updating this question's progress.
    await withUser(u, (tx) => tx`
      INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, due_at, version)
      VALUES (${qid}, ${u}, 'good', 1, 1, ${new Date(Date.now() + 86400_000)}, 1)`);
    const err = await withUser(u, (tx) =>
      rateItem(tx, u, { sessionId, itemId: item.id, rating: "again", requestId: randomUUID(), expectedStateVersion: 0 }),
    ).catch((e) => e);
    expect(err.extra.reason).toBe("STATE_VERSION");
    expect(await logCount(u)).toBe(0);
    expect((await view(u, sessionId)).items[0].status).toBe("pending");
  });

  it("rolls back every write when a step inside the transaction fails", async () => {
    const u = await createUser();
    await seedQuestions(u, 1);
    const { sessionId } = await startDaily(u, 3);
    const [item] = (await view(u, sessionId)).items;
    await expect(
      withUser(u, async (tx) => {
        await rateItem(tx, u, { sessionId, itemId: item.id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0 });
        throw new Error("simulated failure after rating");
      }),
    ).rejects.toThrow("simulated");
    expect(await logCount(u)).toBe(0);
    expect((await withUser(u, (tx) => tx`SELECT count(*) AS n FROM review_states WHERE ${tx.owner()}`))[0].n).toBe(0);
    expect((await view(u, sessionId)).items[0].status).toBe("pending");
  });

  it("skipping writes no rating and leaves the schedule unchanged", async () => {
    const u = await createUser();
    await seedQuestions(u, 2);
    const { sessionId } = await startDaily(u, 5);
    const [first, second] = (await view(u, sessionId)).items;
    await withUser(u, (tx) => skipItem(tx, sessionId, first.id));
    await withUser(u, (tx) => skipItem(tx, sessionId, first.id)); // idempotent
    const res = await withUser(u, (tx) => skipItem(tx, sessionId, second.id));
    expect(res.sessionCompleted).toBe(true);
    expect(await logCount(u)).toBe(0);
    expect((await withUser(u, (tx) => tx`SELECT count(*) AS n FROM review_states WHERE ${tx.owner()}`))[0].n).toBe(0);
  });
});

describe("queue building", () => {
  it("takes due questions first, then new ones within the daily new limit; never pads", async () => {
    const u = await createUser();
    const ids = await seedQuestions(u, 10);
    // Two due questions, the later-due one first in creation order.
    await withUser(u, (tx) => tx`
      INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, due_at)
      VALUES (${ids[8]}, ${u}, 'hard', 0, 1, ${new Date(Date.now() - 3600_000)}),
             (${ids[9]}, ${u}, 'again', 0, 1, ${new Date(Date.now() - 7200_000)}),
             (${ids[7]}, ${u}, 'good', 1, 1, ${new Date(Date.now() + 86400_000)})`);
    const queue = await withUser(u, (tx) => buildDailyQueue(tx, u, 10));
    expect(queue.slice(0, 2)).toEqual([ids[9], ids[8]]);
    // Default daily new limit is 5.
    expect(queue).toHaveLength(7);
    expect(queue.slice(2)).toEqual(ids.slice(0, 5));
    expect(queue).not.toContain(ids[7]);
  });

  it("counts new questions learned today against the limit and excludes archived questions", async () => {
    const u = await createUser();
    const ids = await seedQuestions(u, 4);
    await withUser(u, (tx) => tx`UPDATE profiles SET daily_new_limit = 2 WHERE ${tx.owner()}`);
    await withUser(u, (tx) => setArchived(tx, ids[0], true));
    const { sessionId } = await startDaily(u, 5);
    const v = await view(u, sessionId);
    expect(v.items.map((i) => i.questionId)).toEqual([ids[1], ids[2]]);
    for (const it of v.items) {
      await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: it.id, rating: "again", requestId: randomUUID(), expectedStateVersion: 0 }));
    }
    const o = await withUser(u, (tx) => getTodayOverview(tx, u));
    expect(o.newLearnedToday).toBe(2);
    expect(o.newAvailableToday).toBe(0);
    expect(o.reviewedToday).toBe(2);
    expect(o.dueCount).toBe(0); // due in 10 minutes, not yet
    expect(await withUser(u, (tx) => buildDailyQueue(tx, u, 5))).toEqual([]);
  });

  it("allows only one open session per account and marks archived items unavailable", async () => {
    const u = await createUser();
    const ids = await seedQuestions(u, 3);
    const { sessionId } = await startDaily(u, 3);
    await expect(startDaily(u, 3)).rejects.toMatchObject({ code: "CONFLICT" });
    await withUser(u, (tx) => setArchived(tx, ids[1], true));
    const v = await view(u, sessionId);
    expect(v.items.find((i) => i.questionId === ids[1])?.status).toBe("unavailable");
  });

  it("reset returns a question to new while keeping history", async () => {
    const u = await createUser();
    const [qid] = await seedQuestions(u, 1);
    const { sessionId } = await startDaily(u, 1);
    const [item] = (await view(u, sessionId)).items;
    await withUser(u, (tx) => rateItem(tx, u, { sessionId, itemId: item.id, rating: "good", requestId: randomUUID(), expectedStateVersion: 0 }));
    expect(await withUser(u, (tx) => resetProgress(tx, u, qid))).toBe(true);
    const [state] = await withUser(u, (tx) => tx`SELECT due_at, familiar_streak, version FROM review_states WHERE ${tx.owner()}`);
    expect(state).toEqual({ dueAt: null, familiarStreak: 0, version: 2 });
    expect(await logCount(u)).toBe(1);
    expect((await withUser(u, (tx) => tx`SELECT count(*) AS n FROM review_reset_events WHERE ${tx.owner()}`))[0].n).toBe(1);
  });
});
