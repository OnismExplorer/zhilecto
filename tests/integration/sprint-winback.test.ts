import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import type { Message } from "@/lib/mail";
import { createQuestion } from "@/features/questions/service";
import { createPlan, getPlan, updatePlan } from "@/features/plans/service";
import { currentSprint, planSprint } from "@/features/plans/sprint";
import { reminderSummary } from "@/features/engagement/reminders";
import { runWinback, setWinback, unsubscribeLinks, validUnsubscribe } from "@/features/engagement/winback";
import { POST as unsubscribe } from "@/app/api/unsubscribe/route";
import { submitCode, nextCodingQuestions } from "@/features/practice/coding";
import { createSession, openSessionView } from "@/features/practice/service";
import { questionInput } from "@/lib/validation/schemas";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";
import { randomUUID } from "node:crypto";

setupCleanDatabase();

const DAY = 86400_000;
const MAIL_ENV = { SMTP_URL: "smtp://localhost:1", MAIL_FROM: "知拾 <noreply@test.local>", APP_URL: "https://zl.test" };
const saved: Record<string, string | undefined> = {};
beforeAll(() => {
  for (const [k, v] of Object.entries(MAIL_ENV)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
});
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

/** A review state as if last reviewed `ago` days before now, with this stability (days) and due date. */
async function remembered(u: string, questionId: string, { ago, stability, dueIn }: { ago: number; stability: number; dueIn: number }, now = Date.now()) {
  await withUser(u, (tx) => tx`
    INSERT INTO review_states (question_id, owner_id, last_rating, review_count, last_reviewed_at, due_at, stability, memory_difficulty)
    VALUES (${questionId}, ${u}, 'good', 1, ${new Date(now - ago * DAY)}, ${new Date(now + dueIn * DAY)}, ${stability}, 5)`);
}

describe("面试冲刺", () => {
  it("counts down to the interview and picks the questions least likely remembered on the day", async () => {
    const u = await createUser();
    await withUser(u, (tx) => tx`UPDATE profiles SET timezone = 'UTC' WHERE ${tx.owner()}`);
    const ids = await withUser(u, async (tx) => {
      const make = async (prompt: string, topic = "算法") => (await createQuestion(tx, u, { ...QUESTION, prompt, topic })).id;
      return { solid: await make("快速排序"), shaky: await make("堆排序"), fresh1: await make("拓扑排序"), fresh2: await make("并查集"), other: await make("TCP", "网络") };
    });
    await remembered(u, ids.solid, { ago: 2, stability: 120, dueIn: 60 });
    await remembered(u, ids.shaky, { ago: 2, stability: 1, dueIn: -1 });
    const [topic] = await withUser(u, (tx) => tx<{ id: string }[]>`SELECT id FROM topics WHERE ${tx.owner()} AND name = '算法'`);
    const date = (days: number) => localDateKey(new Date(Date.now() + days * DAY), "UTC");
    const { id: planId } = await withUser(u, (tx) => createPlan(tx, u, { name: "字节二面", targetRole: "后端", targetDate: date(3), dailyGoal: 5, notes: "", topicIds: [topic.id] }));

    const s = (await withUser(u, async (tx) => planSprint(tx, (await getPlan(tx, planId))!, "UTC")))!;
    expect(s).toMatchObject({ daysLeft: 3, total: 4, ready: 1, atRisk: 1, unseen: 2, doneToday: 0, todayTarget: 1, glanceIds: [] });
    // Never reviewed first, then the fading one; the solid one and other topics are left out.
    expect(s.next).toHaveLength(3);
    expect(s.next.slice(0, 2).sort()).toEqual([ids.fresh1, ids.fresh2].sort());
    expect(s.next[2]).toBe(ids.shaky);
    expect(s.todayIds).toHaveLength(1);
    expect(s.recall).toBeGreaterThan(0.2);
    expect(s.recall).toBeLessThan(0.5);

    // The notification leads with the countdown.
    const summary = (await withUser(u, (tx) => reminderSummary(tx, u)))!;
    expect(summary.title).toBe("今天这一题 · 距「字节二面」还有 3 天");

    // The day before: 考前速览 of everything not yet safe.
    await withUser(u, async (tx) => {
      const p = (await getPlan(tx, planId))!;
      await updatePlan(tx, u, planId, p.version, { name: p.name, targetRole: p.targetRole, targetDate: date(1), dailyGoal: p.dailyGoal, notes: "", topicIds: [topic.id] });
    });
    const eve = (await withUser(u, (tx) => currentSprint(tx, "UTC")))!;
    expect(eve).toMatchObject({ planId, daysLeft: 1, todayTarget: 3 });
    expect(eve.glanceIds).toHaveLength(3);

    // More than 30 days out, or already past: no sprint.
    for (const days of [45, -1]) {
      await withUser(u, async (tx) => {
        const p = (await getPlan(tx, planId))!;
        await updatePlan(tx, u, planId, p.version, { name: p.name, targetRole: "", targetDate: date(days), dailyGoal: 5, notes: "", topicIds: [topic.id] });
      });
      expect(await withUser(u, (tx) => currentSprint(tx, "UTC"))).toBeNull();
    }
  });
});

describe("唤回提醒", () => {
  const at = (iso: string) => new Date(iso);

  async function awayUser(label: string, lastDay: string, now: Date) {
    const u = await createUser(label);
    await withUser(u, (tx) => tx`UPDATE profiles SET timezone = 'UTC', reminder_time = '12:00', reminder_enabled = ${false} WHERE ${tx.owner()}`);
    await withUser(u, (tx) => tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u}, ${lastDay}, 2)`);
    const q = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "HTTPS 握手过程是怎样的？" }));
    await remembered(u, q.id, { ago: 6, stability: 2, dueIn: -2 }, now.getTime());
    return u;
  }

  it("sends after 3, 7 and 14 days away, once each, in the reminder hour, and starts over after the next study", async () => {
    const now = at("2026-12-10T12:30:00Z");
    const u = await awayUser("away", "2026-12-06", now);
    const box: Message[] = [];
    const send = async (m: Message) => void box.push(m);

    // Not in the reminder hour yet.
    expect(await runWinback(at("2026-12-10T06:00:00Z"), { send })).toBe(0);
    expect(await runWinback(now, { send })).toBe(1);
    const [first] = box;
    expect(first.subject).toBe("好久不见，1 道题快要忘了");
    expect(first.text).toContain("4 天没见");
    expect(first.text).toContain("HTTPS 握手过程是怎样的？");
    expect(first.text).toContain("https://zl.test/unsubscribe?u=");
    expect(first.headers?.["List-Unsubscribe"]).toMatch(/^<https:\/\/zl\.test\/api\/unsubscribe\?u=.+&s=.+>$/);
    expect(first.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    // Once per step.
    expect(await runWinback(at("2026-12-10T12:40:00Z"), { send })).toBe(0);
    expect(await runWinback(at("2026-12-12T12:30:00Z"), { send })).toBe(0);
    expect(await runWinback(at("2026-12-13T12:30:00Z"), { send })).toBe(1);
    expect(await runWinback(at("2026-12-20T12:30:00Z"), { send })).toBe(1);
    expect(box[2].subject).toMatch(/^最后一次提醒：/);
    expect(box[2].text).toContain("这是这一轮的最后一封提醒");
    expect(await runWinback(at("2026-12-30T12:30:00Z"), { send })).toBe(0);
    expect(box).toHaveLength(3);

    // Studied again, then away again: a new round.
    await withUser(u, (tx) => tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u}, '2027-01-02', 1)`);
    expect(await runWinback(at("2027-01-05T12:30:00Z"), { send })).toBe(1);
  });

  it("leaves out accounts that get daily reminders, turned it off, or cannot be reached; the unsubscribe link turns it off", async () => {
    const now = at("2026-12-10T12:30:00Z");
    const daily = await awayUser("daily", "2026-12-06", now);
    await withUser(daily, (tx) => tx`UPDATE profiles SET reminder_enabled = ${true} WHERE ${tx.owner()}`);
    await withUser(daily, (tx) => tx`INSERT INTO push_subscriptions (owner_id, endpoint) VALUES (${daily}, 'https://push.invalid/x')`);
    const off = await awayUser("off", "2026-12-06", now);
    await setWinback(off, false);
    const github = await awayUser("gh", "2026-12-06", now);
    await withAdmin((tx) => tx`UPDATE users SET email = ${`1+gh-${github.slice(0, 6)}@users.noreply.github.com`} WHERE id = ${github}`);
    const reader = await awayUser("reader", "2026-12-06", now);

    const box: Message[] = [];
    expect(await runWinback(now, { send: async (m) => void box.push(m) })).toBe(1);
    const [{ email }] = await withAdmin((tx) => tx<{ email: string }[]>`SELECT email FROM users WHERE id = ${reader}`);
    expect(box.map((m) => m.to)).toEqual([email]);

    // The unsubscribe link: signed for this account only; one-click POST turns 唤回 off.
    const link = new URL(unsubscribeLinks(reader).oneClick);
    const u = link.searchParams.get("u")!;
    const s = link.searchParams.get("s")!;
    expect(validUnsubscribe({ u, s })).toBe(reader);
    expect(validUnsubscribe({ u: off, s })).toBeNull();
    expect(validUnsubscribe({ u, s: s.slice(0, -1) + (s.endsWith("A") ? "B" : "A") })).toBeNull();
    expect((await unsubscribe(new Request(`https://zl.test/api/unsubscribe?u=${off}&s=${s}`, { method: "POST" }))).status).toBe(400);
    expect((await unsubscribe(new Request(link, { method: "POST" }))).status).toBe(200);
    const [p] = await withUser(reader, (tx) => tx<{ winbackEnabled: boolean }[]>`SELECT winback_enabled FROM profiles WHERE ${tx.owner()}`);
    expect(!!p.winbackEnabled).toBe(false);
    expect(await runWinback(at("2026-12-13T12:30:00Z"), { send: async (m) => void box.push(m) })).toBe(0);
  });

  it("greets in the daily notification too, after days away", async () => {
    const u = await createUser();
    await withUser(u, (tx) => tx`UPDATE profiles SET timezone = 'UTC' WHERE ${tx.owner()}`);
    await withUser(u, (tx) => tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${u}, ${localDateKey(new Date(Date.now() - 5 * DAY), "UTC")}, 1)`);
    const q = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION }));
    await remembered(u, q.id, { ago: 6, stability: 2, dueIn: -1 });
    const s = (await withUser(u, (tx) => reminderSummary(tx, u)))!;
    expect(s.title).toBe("今天这一题 · 好久不见，1 道题快要忘了");
  });
});

describe("接着练同类编程题", () => {
  it("suggests unsolved coding questions sharing tags or the topic, closest first", async () => {
    const u = await createUser();
    const coding = (prompt: string, topic: string, tags: string[], difficulty: "easy" | "medium" | "hard" = "medium") =>
      questionInput.parse({ keyPointsMd: "", personalAnswerMd: "", pitfallsMd: "", answerMd: "略", type: "coding", prompt, topic, tags, difficulty, answerKey: { language: "python", mode: "acm", samples: [{ stdin: "1", expected: "1" }] } });
    const ids = await withUser(u, async (tx) => {
      const make = async (...a: Parameters<typeof coding>) => (await createQuestion(tx, u, coding(...a))).id;
      return {
        done: await make("两数之和", "算法", ["哈希表", "数组"], "easy"),
        twoTags: await make("字母异位词分组", "算法", ["哈希表", "数组"], "medium"),
        sameTag: await make("最长连续序列", "数据库", ["哈希表"], "medium"),
        sameTopic: await make("爬楼梯", "算法", ["动态规划"], "easy"),
        solved: await make("存在重复元素", "算法", ["哈希表"], "easy"),
        unrelated: await make("反转链表", "链表", ["链表"], "easy"),
        essay: (await createQuestion(tx, u, { ...QUESTION, topic: "算法", tags: ["哈希表"] })).id,
      };
    });
    // Accepted before (in another session): not suggested again.
    const earlier = await withUser(u, (tx) => createSession(tx, u, "custom", [ids.solved], {}));
    const [item] = (await withUser(u, (tx) => openSessionView(tx, earlier.sessionId)))!.items;
    await withUser(u, (tx) =>
      submitCode(tx, u, { sessionId: earlier.sessionId, itemId: item.id, language: "python", code: "print(1)", result: { verdict: "AC", passed: 1, total: 1 }, judgedBy: "browser", viewedAnswer: false, requestId: randomUUID(), expectedStateVersion: 0 }),
    );
    await withUser(u, (tx) => tx`UPDATE practice_sessions SET status = 'completed' WHERE ${tx.owner()} AND id = ${earlier.sessionId}`);

    const { sessionId } = await withUser(u, (tx) => createSession(tx, u, "custom", [ids.done], {}));
    const next = await withUser(u, (tx) => nextCodingQuestions(tx, sessionId));
    expect(next.map((n) => n.id)).toEqual([ids.twoTags, ids.sameTag, ids.sameTopic]);
    expect(next[0]).toMatchObject({ reason: "同标签：哈希表、数组", difficulty: "medium" });
    expect(next[2].reason).toBe("同专题：算法");

    // A session without coding questions suggests nothing.
    await withUser(u, (tx) => tx`UPDATE practice_sessions SET status = 'completed' WHERE ${tx.owner()} AND id = ${sessionId}`);
    const plain = await withUser(u, (tx) => createSession(tx, u, "custom", [ids.essay], {}));
    expect(await withUser(u, (tx) => nextCodingQuestions(tx, plain.sessionId))).toEqual([]);
  });
});
