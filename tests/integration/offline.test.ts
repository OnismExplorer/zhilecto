import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { issuePack, packRequest, syncOfflineRatings } from "@/features/offline/service";
import { createQuestion } from "@/features/questions/service";
import { recordQuestionRating } from "@/features/review/service";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("offline packs and sync", () => {
  it("applies offline ratings at the device time, is idempotent, and reports conflicts", async () => {
    const u = await createUser();
    const [a, b] = await withUser(u, async (tx) => [
      (await createQuestion(tx, u, { ...QUESTION, prompt: "离线 A" })).id,
      (await createQuestion(tx, u, { ...QUESTION, prompt: "离线 B" })).id,
    ]);
    const pack = await withUser(u, (tx) => issuePack(tx, u, packRequest.parse({ mode: "due", size: 50 })));
    expect(pack.questions.map((q) => q.id).sort()).toEqual([a, b].sort());
    expect(pack.questions.every((q) => q.stateVersion === 0 && q.isNew)).toBe(true);

    // Someone rates B online before the device syncs.
    await withUser(u, (tx) => recordQuestionRating(tx, u, { questionId: b, rating: "good", requestId: randomUUID(), expectedStateVersion: 0, source: "practice" }));

    const reviewedAt = new Date(Date.now() - 60_000).toISOString();
    const ratings = [
      { requestId: randomUUID(), packId: pack.packId, questionId: a, rating: "good" as const, reviewedAt, expectedStateVersion: 0 },
      // A second offline rating of A builds on the first (version 1).
      { requestId: randomUUID(), packId: pack.packId, questionId: a, rating: "hard" as const, reviewedAt: new Date(Date.now() - 30_000).toISOString(), expectedStateVersion: 1 },
      { requestId: randomUUID(), packId: pack.packId, questionId: b, rating: "again" as const, reviewedAt, expectedStateVersion: 0 },
      { requestId: randomUUID(), packId: randomUUID(), questionId: a, rating: "good" as const, reviewedAt, expectedStateVersion: 2 },
      { requestId: randomUUID(), packId: pack.packId, questionId: a, rating: "good" as const, reviewedAt: "2000-01-01T00:00:00.000Z", expectedStateVersion: 2 },
    ];
    const res = await syncOfflineRatings(u, ratings);
    const byId = new Map(res.map((r) => [r.requestId, r]));
    expect(byId.get(ratings[0].requestId)!.status).toBe("applied");
    expect(byId.get(ratings[1].requestId)!.status).toBe("applied");
    expect(byId.get(ratings[2].requestId)).toMatchObject({ status: "conflict" });
    expect(byId.get(ratings[3].requestId)).toMatchObject({ status: "invalid" });
    expect(byId.get(ratings[4].requestId)!.message).toMatch(/有效期/);

    const [log] = await withUser(u, (tx) => tx<{ reviewedAt: Date; source: string }[]>`
      SELECT reviewed_at, source FROM review_logs WHERE ${tx.owner()} AND request_id = ${ratings[0].requestId}`);
    expect(log.source).toBe("offline");
    expect(log.reviewedAt.toISOString()).toBe(reviewedAt);
    const [state] = await withUser(u, (tx) => tx<{ lastRating: string; version: number }[]>`
      SELECT last_rating, version FROM review_states WHERE ${tx.owner()} AND question_id = ${a}`);
    expect(state).toEqual({ lastRating: "hard", version: 2 });

    // Retrying the same batch writes nothing new.
    const again = await syncOfflineRatings(u, ratings.slice(0, 2));
    expect(again.map((r) => r.status)).toEqual(["replayed", "replayed"]);
    const [{ n }] = await withUser(u, (tx) => tx<{ n: number }[]>`SELECT count(*) AS n FROM review_logs WHERE ${tx.owner()}`);
    expect(n).toBe(3);

    // Another account cannot use this pack.
    const other = await createUser("other");
    const foreign = await syncOfflineRatings(other, [{ ...ratings[0], requestId: randomUUID() }]);
    expect(foreign[0].status).toBe("invalid");
  });
});
