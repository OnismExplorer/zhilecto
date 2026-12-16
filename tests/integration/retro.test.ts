import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { createQuestion } from "@/features/questions/service";
import { createPlan, getPlan } from "@/features/plans/service";
import { pendingRetros, planRetro, saveRetro } from "@/features/plans/retro";
import { createUser, QUESTION, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const DAY = 86400_000;
const date = (days: number) => localDateKey(new Date(Date.now() + days * DAY), "UTC");

async function planOn(u: string, days: number, name = "字节二面") {
  return withUser(u, (tx) => createPlan(tx, u, { name, targetRole: "后端", targetDate: date(days), dailyGoal: 5, notes: "", topicIds: [] }));
}

describe("面试复盘", () => {
  it("asks after the interview day for two weeks, then not again once answered", async () => {
    const u = await createUser();
    const past = await planOn(u, -2);
    await planOn(u, 3, "还没到");
    await planOn(u, -20, "太久之前");
    expect(await withUser(u, (tx) => pendingRetros(tx, "UTC"))).toEqual([expect.objectContaining({ planId: past.id, name: "字节二面", daysAgo: 2 })]);

    await withUser(u, (tx) => saveRetro(tx, u, past.id, { outcome: "skipped", questions: "", note: "" }));
    expect(await withUser(u, (tx) => pendingRetros(tx, "UTC"))).toEqual([]);
    expect((await withUser(u, (tx) => getPlan(tx, past.id)))!.status).toBe("archived");
    await expect(withUser(u, (tx) => saveRetro(tx, u, past.id, { outcome: "passed", questions: "", note: "" }))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("puts the questions asked into the library as new, starred 面试真题", async () => {
    const u = await createUser();
    const plan = await planOn(u, -1);
    const known = await withUser(u, (tx) => createQuestion(tx, u, { ...QUESTION, prompt: "手写 LRU" }));
    const res = await withUser(u, (tx) => saveRetro(tx, u, plan.id, { outcome: "waiting", questions: "1. Redis 为什么快\n- 手写 LRU\n\n项目里最难的问题\nRedis 为什么快", note: "算法题有点紧张" }));
    expect(res).toMatchObject({ created: 2, existing: 1 });
    expect(res.ids).toContain(known.id);

    const rows = await withUser(u, (tx) => tx<{ prompt: string; starred: boolean; source: string }[]>`
      SELECT q.prompt, q.starred_at IS NOT NULL AS starred, q.source_note AS source FROM questions q WHERE q.id IN ${tx.in(res.ids)} ORDER BY q.prompt`);
    expect(rows.map((r) => [r.prompt, Boolean(r.starred)])).toEqual([["Redis 为什么快", true], ["手写 LRU", true], ["项目里最难的问题", true]]);
    const tags = await withUser(u, (tx) => tx<{ name: string }[]>`
      SELECT DISTINCT t.name FROM question_tags qt JOIN tags t ON t.id = qt.tag_id WHERE qt.question_id IN ${tx.in(res.ids.filter((i) => i !== known.id))}`);
    expect(tags.map((t) => t.name)).toEqual(["面试真题"]);

    const retro = await withUser(u, async (tx) => planRetro(tx, (await getPlan(tx, plan.id))!));
    expect(retro).toMatchObject({ outcome: "waiting", note: "算法题有点紧张" });
    expect(retro!.questionIds).toHaveLength(2);
  });

  it("refuses too many or too long questions, and questions with a skip", async () => {
    const u = await createUser();
    const plan = await planOn(u, -1);
    const many = Array.from({ length: 31 }, (_, i) => `题 ${i}`).join("\n");
    await expect(withUser(u, (tx) => saveRetro(tx, u, plan.id, { outcome: "passed", questions: many, note: "" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(withUser(u, (tx) => saveRetro(tx, u, plan.id, { outcome: "passed", questions: "长".repeat(501), note: "" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(withUser(u, (tx) => saveRetro(tx, u, plan.id, { outcome: "skipped", questions: "题", note: "" }))).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
