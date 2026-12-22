import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { generateVapidKeys, resetPushKeysForTesting } from "@/lib/push";
import { createQuestion } from "@/features/questions/service";
import { answerFromNotification, reminderDue, reminderSummary, runReminders } from "@/features/engagement/reminders";
import { randomUUID } from "node:crypto";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const hits: { path: string; auth: string }[] = [];
let base = "";
const server = createServer((req, res) => {
  hits.push({ path: req.url ?? "", auth: String(req.headers.authorization ?? "") });
  res.statusCode = req.url?.includes("gone") ? 410 : 201;
  res.end();
});

beforeAll(async () => {
  const keys = generateVapidKeys();
  process.env.PUSH_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.PUSH_VAPID_PRIVATE_KEY = keys.privateKey;
  // Push services need a contact they can reach (see pushSubject); without one nothing is sent.
  process.env.PUSH_SUBJECT = "mailto:reminders@study.example.edu";
  resetPushKeysForTesting();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  delete process.env.PUSH_VAPID_PUBLIC_KEY;
  delete process.env.PUSH_VAPID_PRIVATE_KEY;
  delete process.env.PUSH_SUBJECT;
  resetPushKeysForTesting();
});

describe("study reminders", () => {
  it("is due from the chosen local time for three hours, once per day", () => {
    const at = new Date("2026-11-07T12:10:00Z"); // 20:10 in Shanghai
    expect(reminderDue(at, "Asia/Shanghai", "20:00", null)).toEqual({ due: true, today: "2026-11-07" });
    expect(reminderDue(at, "Asia/Shanghai", "20:30", null).due).toBe(false);
    expect(reminderDue(at, "Asia/Shanghai", "17:00", null).due).toBe(false);
    expect(reminderDue(at, "Asia/Shanghai", "20:00", "2026-11-07").due).toBe(false);
    expect(reminderDue(at, "UTC", "12:00", "2026-11-06").due).toBe(true);
  });

  it("pushes to each device once per day and removes subscriptions the push service dropped", async () => {
    const u = await createUser();
    const quiet = await createUser("quiet");
    await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION }));
    const now = new Date("2026-11-07T12:10:00Z");
    await withUser(u, async (tx) => {
      await tx`UPDATE profiles SET timezone = 'UTC', reminder_enabled = ${true}, reminder_time = '12:00' WHERE ${tx.owner()}`;
      await tx`INSERT INTO push_subscriptions (owner_id, endpoint) VALUES (${u}, ${`${base}/ok`}), (${u}, ${`${base}/gone`})`;
    });
    await withUser(quiet, (tx) => tx`INSERT INTO push_subscriptions (owner_id, endpoint) VALUES (${quiet}, ${`${base}/quiet`})`);

    expect(await runReminders(now)).toBe(1);
    expect(hits.map((h) => h.path).sort()).toEqual(["/gone", "/ok"]);
    expect(hits[0].auth).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    const left = await withUser(u, (tx) => tx<{ endpoint: string }[]>`SELECT endpoint FROM push_subscriptions WHERE ${tx.owner()}`);
    expect(left.map((l) => l.endpoint)).toEqual([`${base}/ok`]);

    // Already reminded today.
    hits.length = 0;
    expect(await runReminders(new Date(now.getTime() + 5 * 60_000))).toBe(0);
    expect(hits).toHaveLength(0);
  });
});

describe("今天这一题", () => {
  async function dueQuestion(u: string, prompt: string, type: "essay" | "judge" = "essay") {
    const q = await withUser(u, (tx) =>
      createQuestion(tx, u, type === "essay" ? { ...QUESTION, prompt } : { ...QUESTION, prompt, type: "judge", options: null, answerKey: { correct: true } }),
    );
    await withUser(u, (tx) => tx`
      INSERT INTO review_states (question_id, owner_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at, version, updated_at)
      VALUES (${q.id}, ${u}, 'hard', 0, 1, ${new Date(tx.now.getTime() - 3 * 86400_000)}, ${new Date(tx.now.getTime() - 3600_000)}, 1, ${tx.now})`);
    return q.id;
  }

  it("asks the most overdue open question in the reminder", async () => {
    const u = await createUser();
    await dueQuestion(u, "判断题", "judge");
    const id = await dueQuestion(u, "**TCP** 三次握手的目的是什么？");
    const s = await withUser(u, (tx) => reminderSummary(tx, u));
    expect(s).toMatchObject({ title: "今天这一题", body: "TCP 三次握手的目的是什么？", url: `/questions/${id}`, question: { id, stateVersion: 1 } });
  });

  it("records the rating from the buttons once, and refuses a stale one", async () => {
    const u = await createUser();
    const id = await dueQuestion(u, "问答");
    const requestId = randomUUID();
    const first = await withUser(u, (tx) => answerFromNotification(tx, u, { questionId: id, rating: "good", stateVersion: 1, requestId }));
    expect(first!.nextDueAt.getTime()).toBeGreaterThan(Date.now());
    // The same request again (a retried fetch): nothing more is written.
    await withUser(u, (tx) => answerFromNotification(tx, u, { questionId: id, rating: "good", stateVersion: 1, requestId }));
    const logs = await withUser(u, (tx) => tx`SELECT id FROM review_logs WHERE ${tx.owner()} AND question_id = ${id}`);
    expect(logs).toHaveLength(1);
    // Rated elsewhere meanwhile: the notification's version is stale.
    await expect(withUser(u, (tx) => answerFromNotification(tx, u, { questionId: id, rating: "again", stateVersion: 1, requestId: randomUUID() }))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await withUser(u, (tx) => answerFromNotification(tx, u, { questionId: randomUUID(), rating: "good", stateVersion: 0, requestId: randomUUID() }))).toBeNull();
  });
});
