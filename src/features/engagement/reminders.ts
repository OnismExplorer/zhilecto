import "server-only";
import { system, withUser, type Tx } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { localDateKey, zonedTime } from "@/lib/time";
import { getEngagement, type Engagement } from "./service";
import { mdToPlain } from "@/lib/plain-text";
import { recordQuestionRating } from "@/features/review/service";
import { recordAttempt } from "@/features/wrongbook/service";
import type { Rating } from "@/lib/review/scheduler";
import { countdownText, currentSprint, type Sprint } from "@/features/plans/sprint";
import { recentNudge } from "@/features/groups/nudges";
import { recentUnread } from "@/features/notifications/service";
import { comeback, type Comeback } from "./absence";

/** Reminders are sent from the chosen local time until three hours later (catches downtime). */
const WINDOW_MINUTES = 180;

export function reminderDue(now: Date, tz: string, time: string, lastRemindedOn: string | null): { due: boolean; today: string } {
  const today = localDateKey(now, tz);
  if (lastRemindedOn === today) return { due: false, today };
  const { hour, minute } = zonedTime(now, tz);
  const [h, m] = time.split(":").map(Number);
  const diff = hour * 60 + minute - (h * 60 + m);
  return { due: diff >= 0 && diff < WINDOW_MINUTES, today };
}

/** 今天这一题: a due question asked right in the notification (answered from its buttons). */
export type NotificationQuestion = { id: string; prompt: string; stateVersion: number };
export type ReminderSummary = { title: string; body: string; url: string; question?: NotificationQuestion };

/**
 * The question a reminder asks: the most overdue one, preferring open questions (recalled in
 * one's head, which suits a notification) over choices and code.
 */
export async function todayQuestion(tx: Tx): Promise<NotificationQuestion | null> {
  const [q] = await tx<{ id: string; prompt: string; version: number }[]>`
    SELECT q.id, q.prompt, rs.version FROM questions q JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND rs.due_at <= ${tx.now}
    ORDER BY CASE q.type WHEN 'essay' THEN 0 WHEN 'blank' THEN 1 WHEN 'judge' THEN 2 ELSE 3 END, rs.due_at
    LIMIT 1`;
  return q ? { id: q.id, prompt: mdToPlain(q.prompt, 120), stateVersion: q.version } : null;
}

/**
 * A rating given from a notification's buttons: recorded like a practice rating (schedule,
 * wrong-answer book, today's count). Retrying the same request does nothing more.
 */
export async function answerFromNotification(
  tx: Tx,
  ownerId: string,
  input: { questionId: string; rating: Rating; stateVersion: number; requestId: string },
) {
  const [prior] = await tx<{ nextDueAt: Date }[]>`SELECT next_due_at FROM review_logs WHERE ${tx.owner()} AND request_id = ${input.requestId}`;
  if (prior) return { nextDueAt: prior.nextDueAt };
  const [q] = await tx<{ archivedAt: Date | null }[]>`SELECT archived_at FROM questions WHERE ${tx.owner()} AND id = ${input.questionId}`;
  if (!q || q.archivedAt) return null;
  const r = await recordQuestionRating(tx, ownerId, {
    questionId: input.questionId,
    rating: input.rating,
    requestId: input.requestId,
    expectedStateVersion: input.stateVersion,
    source: "practice",
  });
  await recordAttempt(tx, ownerId, input.questionId, input.rating === "again" ? "wrong" : input.rating === "good" ? "right" : "unsure", "practice");
  return { nextDueAt: r.nextDueAt };
}

/**
 * How a reminder speaks of the streak, when today is still open: one study keeps it (a day with
 * any study counts); if not, a 休息卡 in hand covers the day, or the streak ends. Null when there
 * is no streak at stake.
 */
export function streakAtStake(e: Pick<Engagement, "streak" | "streakIncludesToday" | "restCards">): { title: string; hint: string } | null {
  if (e.streak <= 0 || e.streakIncludesToday) return null;
  return {
    title: `学 1 次就能保住 ${e.streak} 天连续`,
    hint: e.restCards > 0 ? `今天不学的话会用掉 1 张休息卡（还剩 ${e.restCards} 张）。` : "手上没有休息卡了，今天断了就要从头数。",
  };
}

/** How a reminder speaks of an interview sprint. */
export function sprintLine(s: Pick<Sprint, "name" | "daysLeft" | "todayTarget" | "doneToday">) {
  const when = s.daysLeft === 0 ? `今天就是「${s.name}」` : `距「${s.name}」${countdownText(s.daysLeft)}`;
  const left = s.todayTarget - s.doneToday;
  return { title: when, detail: s.daysLeft > 0 && left > 0 ? `今日冲刺还差 ${left} 道` : s.daysLeft === 0 ? "最后过一遍最容易忘的" : null };
}

/** How a reminder greets someone away for a while (唤回): what is fading meanwhile. */
export function comebackLine(c: Pick<Comeback, "daysAway" | "fading">) {
  return { title: c.fading ? `好久不见，${c.fading} 道题快要忘了` : `${c.daysAway} 天没见了`, detail: `已经 ${c.daysAway} 天没来了，花几分钟就能拾回来。` };
}

/** What the notification says (also used by the service worker after a push). */
export async function reminderSummary(tx: Tx, ownerId: string): Promise<ReminderSummary | null> {
  const [due] = await tx<{ n: number }[]>`
    SELECT count(*) AS n FROM questions q JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND rs.due_at <= ${tx.now}`;
  const e = await getEngagement(tx, ownerId, 1);
  // Right after the reminder of an interview (jobs/reminders).
  const interview = await recentUnread(tx, "interview");
  if (interview) return { title: interview.title, body: interview.body, url: interview.href ?? "/jobs" };
  // Right after a teammate's 拍一拍 (the push it sent asks for this summary).
  const nudge = e.today === 0 ? await recentNudge(tx) : null;
  if (nudge) return { title: `${nudge.from} 拍了拍你`, body: `「${nudge.groupName}」的队友在等你今天的一次学习，做几道题就好。`, url: `/groups/${nudge.groupId}` };
  // Right after the judge finished an exam's coding answers (exams/judging).
  const judged = await recentUnread(tx, "exam");
  if (judged) return { title: judged.title, body: judged.body, url: judged.href ?? "/exams" };
  // Right after a 每周挑战 reminder (engagement/weekly).
  const challenge = await recentUnread(tx, "challenge");
  if (challenge) return { title: challenge.title, body: challenge.body, url: challenge.href ?? "/challenge" };
  const [{ timezone }] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`;
  const sprint = await currentSprint(tx, timezone);
  const sprintLeft = sprint && sprint.daysLeft > 0 ? sprint.todayTarget - sprint.doneToday : 0;
  if (e.today >= e.goal && due.n === 0 && sprintLeft <= 0) return null;
  const stake = streakAtStake(e);
  const away = await comeback(tx, timezone);
  const back = away ? comebackLine(away) : null;
  const run = sprint ? sprintLine(sprint) : null;
  // One headline: a streak at stake, then 好久不见, then the interview countdown.
  const headline = stake?.title ?? back?.title ?? run?.title ?? null;
  const question = due.n ? await todayQuestion(tx) : null;
  if (question) {
    // Asked right in the notification: answer from its buttons, or open it to see the answer.
    return {
      title: headline ? `今天这一题 · ${headline}` : "今天这一题",
      body: question.prompt,
      url: `/questions/${question.id}`,
      question,
    };
  }
  const left = e.goal - e.today;
  const parts = [
    run && run.title !== headline ? run.title : null,
    run?.detail ?? null,
    due.n ? `${due.n} 道题已到期` : null,
    left > 0 ? (e.today > 0 ? `再学 ${left} 次就灌满今天的杯子` : `今日目标 ${e.goal} 次`) : null,
  ].filter(Boolean);
  return {
    title: headline ?? (e.today > 0 ? "今天的杯子还差一点" : "该复习啦"),
    body: `${parts.join("，")}。${stake ? stake.hint : back ? back.detail : "花几分钟，把知识拾起来。"}`,
    url: "/today",
  };
}

/** Pushes to a user's devices, keeping each subscription's record (dropping ones the service gave up). */
export async function pushToDevices(userId: string, devices: { id: string; endpoint: string }[]): Promise<number> {
  let sent = 0;
  for (const d of devices) {
    const outcome = await sendPush(d.endpoint);
    await withUser(userId, (tx) =>
      outcome === "gone"
        ? tx`DELETE FROM push_subscriptions WHERE ${tx.owner()} AND id = ${d.id}`
        : outcome === "sent"
          ? tx`UPDATE push_subscriptions SET last_sent_at = ${tx.now}, failures = 0 WHERE ${tx.owner()} AND id = ${d.id}`
          : tx`UPDATE push_subscriptions SET failures = failures + 1 WHERE ${tx.owner()} AND id = ${d.id}`,
    );
    if (outcome === "sent") sent++;
  }
  return sent;
}

/**
 * One pass of the reminder scheduler: for each account with reminders on and the time reached,
 * claim today's reminder (so several instances never double-send) and push to its devices.
 */
export async function runReminders(now = new Date()): Promise<number> {
  const users = await system()<{ id: string }[]>`SELECT id FROM users ORDER BY id`;
  let sent = 0;
  for (const u of users) {
    const devices = await withUser(u.id, async (tx) => {
      const [p] = await tx<{ timezone: string; reminderEnabled: boolean; reminderTime: string; lastRemindedOn: string | null }[]>`
        SELECT timezone, reminder_enabled, reminder_time, last_reminded_on FROM profiles WHERE ${tx.owner()}`;
      if (!p || !p.reminderEnabled) return [];
      const { due, today } = reminderDue(now, p.timezone, p.reminderTime, p.lastRemindedOn);
      if (!due) return [];
      const claimed = await tx`
        UPDATE profiles SET last_reminded_on = ${today}
        WHERE ${tx.owner()} AND (last_reminded_on IS NULL OR last_reminded_on <> ${today})`;
      if (!claimed.count) return [];
      if (!(await reminderSummary(tx, u.id))) return [];
      return tx<{ id: string; endpoint: string }[]>`SELECT id, endpoint FROM push_subscriptions WHERE ${tx.owner()}`;
    });
    sent += await pushToDevices(u.id, devices);
  }
  return sent;
}
