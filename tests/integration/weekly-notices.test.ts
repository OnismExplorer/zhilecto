import { describe, expect, it } from "vitest";
import { withAdmin, withUser } from "@/lib/db";
import { bankQuestionInput, createBank, saveBankQuestion, setBankOfficial } from "@/features/banks/service";
import { createGroup, groupBoard, joinGroup } from "@/features/groups/service";
import { listNotifications } from "@/features/notifications/service";
import { reminderSummary } from "@/features/engagement/reminders";
import { CHALLENGE_NOTICE, runWeeklyNotices, setWeeklyNotices } from "@/features/engagement/weekly";
import { currentWeek } from "@/features/challenges/service";
import { shiftDay } from "@/features/engagement/streak";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

// This week's Monday and Sunday at 20:05 in Asia/Shanghai (everyone's reminder time below).
const week = () => currentWeek(new Date());
const at = (day: string, hm = "12:05") => new Date(`${day}T${hm}:00Z`);

async function user(label: string) {
  const id = await createUser(label);
  await withUser(id, (tx) => tx`UPDATE profiles SET timezone = 'Asia/Shanghai', reminder_time = '20:00' WHERE ${tx.owner()}`);
  return id;
}

async function officialQuestions() {
  const admin = await createUser("admin");
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${admin})`);
  const bank = await withUser(admin, (tx) => createBank(tx, admin, { name: "官方", description: "" }));
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) {
    const data = bankQuestionInput.parse({ type: "single", prompt: `题 ${i}`, options: [{ id: "a", md: "甲" }, { id: "b", md: "乙" }], answerKey: { correct: "b" } });
    ids.push((await withUser(admin, (tx) => saveBankQuestion(tx, bank.id, data))).id);
  }
  await withUser(admin, (tx) => setBankOfficial(tx, bank.id, { official: true, category: "后端" }));
  return ids;
}

const notes = async (u: string) => (await withUser(u, (tx) => listNotifications(tx))).rows;

describe("小组周报与每周挑战提醒", () => {
  it("sends each group last week's team goal on Monday, once, in the reminder hour", async () => {
    const [a, b] = [await user("a"), await user("b")];
    const { id } = await createGroup(a, { name: "互助", weeklyTarget: 5 });
    await joinGroup(b, (await groupBoard(a, id))!.inviteToken!);
    const joined = new Date(Date.now() - 20 * 86400_000);
    await withAdmin((tx) => tx`UPDATE study_group_members SET joined_at = ${joined} WHERE group_id = ${id}`);
    const lastSunday = shiftDay(week(), -1);
    await withUser(a, (tx) => tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${a}, ${shiftDay(lastSunday, -1)}, 6)`);
    await withUser(b, (tx) => tx`INSERT INTO activity_days (owner_id, day, count) VALUES (${b}, ${lastSunday}, 5)`);

    // Before the reminder hour: nothing.
    expect(await runWeeklyNotices(at(week(), "10:00"))).toEqual({ digests: 0, challenge: 0 });
    expect(await runWeeklyNotices(at(week()))).toEqual({ digests: 2, challenge: 0 });
    expect((await notes(a))[0]).toMatchObject({ kind: "group", title: "「互助」上周的合作目标完成了", href: `/groups/${id}` });
    expect(await runWeeklyNotices(at(week(), "12:10"))).toEqual({ digests: 0, challenge: 0 });

    // Not on other days; not when turned off.
    await withUser(b, (tx) => tx`UPDATE profiles SET group_digest_week = NULL WHERE ${tx.owner()}`);
    await setWeeklyNotices(b, { groupDigest: false });
    expect(await runWeeklyNotices(at(week()))).toEqual({ digests: 0, challenge: 0 });
    expect(await runWeeklyNotices(at(shiftDay(week(), 2)))).toEqual({ digests: 0, challenge: 0 });
  });

  it("reminds last week's participants of the new challenge, and recent ones on its last day", async () => {
    const ids = await officialQuestions();
    const [regular, lapsed, never, done] = [await user("r"), await user("l"), await user("n"), await user("d")];
    for (const w of [shiftDay(week(), -7), shiftDay(week(), -21), week()]) {
      await withAdmin((tx) => tx`INSERT INTO weekly_challenges (week, track, question_ids) VALUES (${w}, '', ${ids.join(",")})`);
    }
    const entry = (u: string, w: string) =>
      withAdmin((tx) => tx`INSERT INTO challenge_entries (week, track, user_id, exam_id, counted, submitted_at, correct, total, elapsed_ms) VALUES (${w}, '', ${u}, ${crypto.randomUUID()}, ${true}, ${new Date()}, 3, 5, 60000)`);
    await entry(regular, shiftDay(week(), -7));
    await entry(lapsed, shiftDay(week(), -21));
    await entry(done, shiftDay(week(), -7));
    await entry(done, week());

    expect(await runWeeklyNotices(at(week()))).toEqual({ digests: 0, challenge: 1 });
    expect((await notes(regular))[0]).toMatchObject({ kind: "challenge", title: CHALLENGE_NOTICE[1].title, href: "/challenge" });
    // A push right after it says the same.
    expect(await withUser(regular, (tx) => reminderSummary(tx, regular))).toMatchObject({ title: CHALLENGE_NOTICE[1].title, url: "/challenge" });
    expect(await notes(lapsed)).toEqual([]);
    expect(await notes(never)).toEqual([]);
    expect(await notes(done)).toEqual([]);
    expect(await runWeeklyNotices(at(week(), "12:10"))).toEqual({ digests: 0, challenge: 0 });

    // Sunday: everyone active in the last four weeks who has not done this one.
    expect(await runWeeklyNotices(at(shiftDay(week(), 6)))).toEqual({ digests: 0, challenge: 2 });
    expect((await notes(lapsed))[0]).toMatchObject({ title: CHALLENGE_NOTICE[2].title });
    expect(await notes(never)).toEqual([]);

    await setWeeklyNotices(lapsed, { challengeReminder: false });
    await withUser(lapsed, (tx) => tx`UPDATE profiles SET challenge_reminded = NULL WHERE ${tx.owner()}`);
    expect(await runWeeklyNotices(at(shiftDay(week(), 6)))).toEqual({ digests: 0, challenge: 0 });
  });
});
