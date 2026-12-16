"use server";

import { z } from "zod";
import { authed } from "@/lib/action";
import { withUser } from "@/lib/db";
import { checkinMonth, getEngagement } from "./service";
import { getOpenSession } from "@/features/practice/service";

/** Another month of the 拾光日历 (the calendar starts on this month, rendered with the page). */
export async function checkinMonthAction(month: string) {
  return authed(
    (user) =>
      withUser(user.id, (tx) =>
        checkinMonth(
          tx,
          z
            .string()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
            .parse(month),
        ),
      ),
    { readOnly: true },
  );
}

/** Where today stands, at a glance (the 今日 glass held down, the tool dock). */
export type StudyPulse = {
  today: number;
  goal: number;
  streak: number;
  includesToday: boolean;
  due: number;
  /** A practice left open, to carry on with. */
  open: { id: string; done: number; total: number } | null;
};

export async function studyPulseAction() {
  return authed(
    (user) =>
      withUser(user.id, async (tx): Promise<StudyPulse> => {
        const [e, open, [due]] = await Promise.all([
          getEngagement(tx, user.id, 1),
          getOpenSession(tx),
          tx<{ n: number }[]>`
            SELECT count(*) AS n FROM questions q JOIN review_states rs ON rs.question_id = q.id
            WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND rs.due_at <= ${tx.now}`,
        ]);
        return {
          today: e.today,
          goal: e.goal,
          streak: e.streak,
          includesToday: e.streakIncludesToday,
          due: Number(due?.n ?? 0),
          open: open ? { id: open.id, done: Number(open.rated) + Number(open.skipped), total: Number(open.total) } : null,
        };
      }),
    { readOnly: true },
  );
}
