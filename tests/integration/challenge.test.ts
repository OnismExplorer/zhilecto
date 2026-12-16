import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { bankQuestionInput, createBank, saveBankQuestion, setBankOfficial } from "@/features/banks/service";
import { getExamView, saveExamAnswer, submitExam } from "@/features/exams/service";
import { wrongBookCount } from "@/features/wrongbook/service";
import { challengeOfExam, challengePage, challengeWaiting, currentWeek, startChallenge } from "@/features/challenges/service";
import { shiftDay } from "@/features/engagement/streak";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

const OPTIONS = [
  { id: "a", md: "甲" },
  { id: "b", md: "乙" },
];

/** An official bank in 后端 with six auto-graded questions (the answer is always b). */
async function officialBank(n = 6, category = "后端") {
  const admin = await createUser("admin");
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
  const bank = await withUser(admin, (tx) => createBank(tx, admin, { name: "后端基础", description: "" }));
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) {
    const data = bankQuestionInput.parse({ type: "single", prompt: `第 ${i} 题`, options: OPTIONS, answerKey: { correct: "b" }, topicName: "后端" });
    ids.push((await withUser(admin, (tx) => saveBankQuestion(tx, bank.id, data))).id);
  }
  await withUser(admin, (tx) => setBankOfficial(tx, bank.id, { official: true, category }));
  return { bankId: bank.id, ids };
}

/** Answers the first `right` questions with b and the rest with a, then submits. */
async function answer(u: string, examId: string, right: number) {
  await withUser(u, async (tx) => {
    const view = (await getExamView(tx, u, examId))!;
    for (const [i, item] of view.items.entries()) await saveExamAnswer(tx, u, { examId, itemId: item.id, response: { kind: "single", choice: i < right ? "b" : "a" } });
    await submitExam(tx, u, examId);
  });
}

const week = () => currentWeek(new Date());
const originsOf = async (u: string, examId: string) =>
  withUser(u, (tx) => tx<{ origin: string }[]>`
    SELECT q.origin_bank_question_id AS origin FROM exam_items i JOIN questions q ON q.id = i.question_id WHERE i.exam_id = ${examId} ORDER BY i.position`);

describe("每周挑战", () => {
  it("gives everyone the same questions once a week and compares only as a share of participants", async () => {
    const { ids } = await officialBank();
    const users = await Promise.all(["a", "b", "c", "d", "e"].map((l) => createUser(l)));
    const page = await challengePage(users[0], "");
    expect(page.tracks).toEqual([{ track: "", label: "综合" }, { track: "后端", label: "后端" }]);
    expect(page.current).toMatchObject({ week: week(), status: "open", result: null });
    expect(await withUser(users[0], (tx) => challengeWaiting(tx, users[0]))).toBe(true);

    const exams: string[] = [];
    for (const u of users) exams.push((await startChallenge(u, week(), "")).examId);
    const first = (await originsOf(users[0], exams[0])).map((r) => r.origin);
    expect(first).toHaveLength(5);
    expect(first.every((id) => ids.includes(id))).toBe(true);
    expect((await originsOf(users[4], exams[4])).map((r) => r.origin)).toEqual(first);
    // Starting again resumes the same attempt.
    expect(await startChallenge(users[0], week(), "")).toEqual({ examId: exams[0] });
    expect(await withUser(users[0], (tx) => challengeWaiting(tx, users[0]))).toBe(false);

    await answer(users[0], exams[0], 5);
    // Alone so far: no comparison yet. Points for finishing, whatever the score.
    expect((await challengePage(users[0], "")).current).toMatchObject({ status: "done", result: { correct: 5, total: 5, ahead: null, participants: 1, marks: ["right", "right", "right", "right", "right"] } });
    const points = await withUser(users[0], (tx) => tx<{ delta: number }[]>`SELECT delta FROM point_ledger WHERE ${tx.owner()} AND reason = 'weekly_challenge'`);
    expect(points.map((p) => Number(p.delta))).toEqual([3]);
    await expect(startChallenge(users[0], week(), "")).rejects.toMatchObject({ code: "CONFLICT" });

    for (const [i, u] of users.slice(1).entries()) await answer(u, exams[i + 1], i);
    expect((await challengePage(users[0], "")).current!.result).toMatchObject({ ahead: 100, participants: 5 });
    // 3 right: ahead of the 0, 1 and 2, behind the 5.
    expect((await challengePage(users[4], "")).current!.result).toMatchObject({ correct: 3, ahead: 75, marks: ["right", "right", "right", "wrong", "wrong"] });
    // Wrong answers are in the 错题本, the questions in the library; the result page links back.
    expect(await withUser(users[1], (tx) => wrongBookCount(tx))).toBe(5);
    expect(await withUser(users[1], (tx) => challengeOfExam(tx, exams[1]))).toEqual({ track: "" });
  });

  it("lets a missed week be done later without comparing it, and closes a timed-out attempt", async () => {
    const { ids } = await officialBank();
    const u = await createUser("late");
    const last = shiftDay(week(), -7);
    await withAdmin((tx) => tx`INSERT INTO weekly_challenges (week, track, question_ids) VALUES (${last}, '后端', ${ids.slice(0, 5).join(",")})`);

    const page = await challengePage(u, "后端");
    expect(page.track).toEqual({ track: "后端", label: "后端" });
    expect(page.past).toEqual([expect.objectContaining({ week: last, status: "open" })]);
    const { examId } = await startChallenge(u, last, "后端");
    expect((await originsOf(u, examId)).map((r) => r.origin)).toEqual(ids.slice(0, 5));
    await answer(u, examId, 2);
    const after = await challengePage(u, "后端");
    expect(after.past[0]).toMatchObject({ status: "done", result: { correct: 2, counted: false, ahead: null, participants: 0 } });
    expect(await withUser(u, (tx) => tx`SELECT 1 FROM point_ledger WHERE ${tx.owner()} AND reason = 'weekly_challenge'`)).toHaveLength(0);

    // This week's attempt left open past its time: graded on the next visit, nothing answered, no points.
    const { examId: open } = await startChallenge(u, week(), "后端");
    const past = new Date(Date.now() - 60_000);
    await withAdmin((tx) => tx`UPDATE exams SET deadline_at = ${past}, started_at = ${new Date(past.getTime() - 15 * 60_000)} WHERE id = ${open}`, u);
    const closed = (await challengePage(u, "后端")).current!;
    expect(closed).toMatchObject({ status: "done", result: { correct: 0, counted: true, marks: ["blank", "blank", "blank", "blank", "blank"] } });
    expect(await withUser(u, (tx) => tx`SELECT 1 FROM point_ledger WHERE ${tx.owner()} AND reason = 'weekly_challenge'`)).toHaveLength(0);

    await expect(startChallenge(u, shiftDay(week(), 7), "后端")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(startChallenge(u, shiftDay(week(), -70), "后端")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(startChallenge(u, week(), "前端")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("compares with every earlier result when few take part this week, and leads with my own progress", async () => {
    const { ids } = await officialBank();
    const me = await createUser("me");
    const last = shiftDay(week(), -7);
    await withAdmin((tx) => tx`INSERT INTO weekly_challenges (week, track, question_ids) VALUES (${last}, '', ${ids.slice(0, 5).join(",")})`);
    const result = (u: string, w: string, correct: number, elapsedMs: number) =>
      withAdmin((tx) => tx`
        INSERT INTO challenge_entries (week, track, user_id, exam_id, counted, submitted_at, correct, total, elapsed_ms)
        VALUES (${w}, '', ${u}, ${crypto.randomUUID()}, ${true}, ${new Date()}, ${correct}, 5, ${elapsedMs})`);
    for (const [i, c] of [1, 2, 3, 5, 5].entries()) await result(await createUser(`past${i}`), last, c, 60_000);
    await result(me, last, 2, 200_000);

    const { examId } = await startChallenge(me, week(), "");
    await answer(me, examId, 4);
    const page = await challengePage(me, "");
    // Alone this week: against last week's five results (4/5 beats 1, 2 and 3 of them).
    expect(page.current!.result).toMatchObject({ correct: 4, scope: "all", ahead: 60, pool: 5, participants: 1 });
    expect(page.self).toMatchObject({ first: false, delta: 2, personalBest: true, previous: { week: last, correct: 2 } });
    expect(page.history.map((h) => [h.week, h.correct])).toEqual([[last, 2], [week(), 4]]);
  });

  it("needs enough auto-graded official questions", async () => {
    const u = await createUser("u");
    expect(await challengePage(u, "")).toMatchObject({ tracks: [], track: null, current: null });
    expect(await withUser(u, (tx) => challengeWaiting(tx, u))).toBe(false);
    await officialBank(4);
    expect((await challengePage(u, "")).tracks).toEqual([]);
  });
});
