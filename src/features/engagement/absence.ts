import "server-only";
import type { Tx } from "@/lib/db";
import { localDateKey } from "@/lib/time";
import { mdToPlain } from "@/lib/plain-text";

/** Away this many days (since the last day with any study) counts as 好久不见. */
export const AWAY_DAYS = 3;
/** 唤回提醒: one message after each of these many days away, then nothing until the next study. */
export const WINBACK_DAYS = [3, 7, 14] as const;

/** Whole days from one YYYY-MM-DD to another. */
export function dayDiff(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400_000);
}

/**
 * The 唤回 message due after `daysAway` days, given how many of this absence's were sent: the
 * latest step reached, so someone who turned reminders back on after ten days gets the 7-day
 * message, not the 3-day one followed by the 7-day one. Null when nothing more is due.
 */
export function winbackStageDue(daysAway: number, sent: number): number | null {
  const reached = WINBACK_DAYS.filter((d) => daysAway >= d).length;
  return reached > sent ? reached : null;
}

export type Comeback = {
  /** The last day with any study (YYYY-MM-DD, user's time zone). */
  lastDay: string;
  daysAway: number;
  /** Reviewed questions past their due time: being forgotten. */
  fading: number;
  /** The first few to bring back, the longest overdue first. */
  ids: string[];
  prompts: string[];
};

const PROMPT_CHARS = 60;

/** Last day with any study, or null for an account that never studied. */
export async function lastStudyDay(tx: Tx): Promise<string | null> {
  const [row] = await tx<{ day: string | null }[]>`SELECT max(day) AS day FROM activity_days WHERE ${tx.owner()} AND count > 0`;
  return row?.day ?? null;
}

/** 好久不见: away AWAY_DAYS or more (today not studied yet), with what is fading meanwhile. */
export async function comeback(tx: Tx, timezone: string, size = 3, now: Date = tx.now): Promise<Comeback | null> {
  const lastDay = await lastStudyDay(tx);
  if (!lastDay) return null;
  const daysAway = dayDiff(lastDay, localDateKey(now, timezone));
  if (daysAway < AWAY_DAYS) return null;
  const [{ n }] = await tx<{ n: number }[]>`
    SELECT count(*) AS n FROM questions q JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND rs.last_reviewed_at IS NOT NULL AND rs.due_at <= ${now}`;
  const rows = await tx<{ id: string; title: string; prompt: string }[]>`
    SELECT q.id, q.title, q.prompt FROM questions q JOIN review_states rs ON rs.question_id = q.id
    WHERE ${tx.owner("q")} AND q.archived_at IS NULL AND rs.last_reviewed_at IS NOT NULL AND rs.due_at <= ${now}
    ORDER BY rs.due_at, q.id LIMIT ${size}`;
  const plain = (r: { title: string; prompt: string }) => {
    const t = (r.title?.trim() || mdToPlain(r.prompt)).replace(/\s+/g, " ").trim();
    return t.length > PROMPT_CHARS ? `${t.slice(0, PROMPT_CHARS)}…` : t;
  };
  return { lastDay, daysAway, fading: Number(n), ids: rows.map((r) => r.id), prompts: rows.map(plain) };
}
