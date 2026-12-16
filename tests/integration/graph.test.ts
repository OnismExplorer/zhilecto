import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { createQuestion } from "@/features/questions/service";
import { loadGraph } from "@/features/graph/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const DAY = 86_400_000;

describe("knowledge map: due plants and the year's history", () => {
  it("marks known questions that are due, and replays the last year's ratings by question and day", async () => {
    const u = await createUser();
    const a = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "已到期" }));
    const b = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "未到期" }));
    await withUser(u, async (tx) => {
      const now = tx.now.getTime();
      for (const [q, ago, rating] of [
        [a.id, 400, "again"], // older than a year: left out
        [a.id, 30, "hard"],
        [a.id, 10, "good"],
        [b.id, 5, "good"],
      ] as const) {
        const at = new Date(now - ago * DAY);
        await tx`INSERT INTO review_logs (owner_id, question_id, rating, reviewed_at, next_due_at, interval_seconds, familiar_streak, was_new, algorithm_version, request_id)
          VALUES (${u}, ${q}, ${rating}, ${at}, ${new Date(at.getTime() + DAY)}, 86400, 1, false, 'v1', ${randomUUID()})`;
      }
      for (const [q, due] of [
        [a.id, now - DAY],
        [b.id, now + 5 * DAY],
      ] as const) {
        await tx`INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at, version, updated_at)
          VALUES (${q}, ${u}, 'good', 1, 2, ${tx.now}, ${new Date(due)}, 1, ${tx.now})`;
      }
    });
    const g = await withUser(u, (tx) => loadGraph(tx));
    const questions = g.nodes.filter((n) => n.kind === "question");
    expect(questions.find((n) => n.label === "已到期")).toMatchObject({ rating: "good", due: true });
    expect(questions.find((n) => n.label === "未到期")).toMatchObject({ rating: "good", due: false });
    expect(g.history.days).toBeGreaterThanOrEqual(364);
    const ia = questions.findIndex((n) => n.label === "已到期");
    const ib = questions.findIndex((n) => n.label === "未到期");
    // In time order, the question's index, the day and the rating (0 不会, 1 模糊, 2 熟悉).
    expect(g.history.events.map(([q, , r]) => [q, r])).toEqual([
      [ia, 1],
      [ia, 2],
      [ib, 2],
    ]);
    const days = g.history.events.map(([, d]) => d);
    expect(days).toEqual([...days].sort((x, y) => x - y));
    expect(Math.max(...days)).toBeLessThanOrEqual(g.history.days);
  });
});
