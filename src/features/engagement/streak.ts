/**
 * Streaks with 休息卡 (rest days). A day is active when something was learned; a rest day is a
 * missed day covered by a card, which keeps the streak going without adding to it. Cards are
 * granted one a week (Mondays, local time) up to a small stock and spent automatically: when the
 * days missed since the last active day can all be covered, they are, so one off day (or two)
 * never wipes out a long streak. Pure functions; the service stores the results.
 */

/** Cards held at most from the weekly grant (more can come from rewards, up to FREEZE_CAP). */
export const FREEZE_WEEKLY_MAX = 2;
export const FREEZE_CAP = 5;
/** A streak shorter than this is not worth a card. */
const MIN_STREAK_TO_SAVE = 2;

export const shiftDay = (key: string, d: number) => {
  const [y, m, day] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day + d)).toISOString().slice(0, 10);
};

/** The Monday of the week a local day belongs to. */
export function weekStart(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return shiftDay(day, -dow);
}

/** Days with activity counted, ending today (or yesterday while today is still open); rest days bridge without counting. */
export function currentStreak(active: (day: string) => boolean, rest: Set<string>, today: string) {
  let streak = 0;
  let cursor = active(today) ? today : shiftDay(today, -1);
  for (;;) {
    if (active(cursor)) streak++;
    else if (!rest.has(cursor)) break;
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

/** The longest run of active days, rest days bridging (sorted active days in). */
export function bestStreak(activeDays: string[], rest: Set<string>) {
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of activeDays) {
    let bridged = false;
    if (prev) {
      let c = shiftDay(prev, 1);
      while (c !== day && rest.has(c)) c = shiftDay(c, 1);
      bridged = c === day;
    }
    run = bridged ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }
  return best;
}

/**
 * Settles the cards on a visit: grants this week's card if not yet granted, then covers the days
 * missed since the last active day when there are enough cards (and a streak worth keeping).
 */
export function settleRestDays(opts: {
  today: string;
  active: (day: string) => boolean;
  rest: Set<string>;
  cards: number;
  grantedWeek: string | null;
  /** Most recent active day before today, if any. */
  lastActive: string | null;
}): { cards: number; grantedWeek: string; newRest: string[] } {
  const week = weekStart(opts.today);
  let cards = opts.cards;
  if (opts.grantedWeek !== week) cards = Math.max(cards, Math.min(FREEZE_WEEKLY_MAX, cards + 1));
  const newRest: string[] = [];
  if (opts.lastActive && opts.lastActive < opts.today) {
    const missing: string[] = [];
    for (let d = shiftDay(opts.lastActive, 1); d < opts.today; d = shiftDay(d, 1)) if (!opts.active(d) && !opts.rest.has(d)) missing.push(d);
    const saved = currentStreak(opts.active, opts.rest, opts.lastActive);
    if (missing.length && missing.length <= cards && saved >= MIN_STREAK_TO_SAVE) {
      newRest.push(...missing);
      cards -= missing.length;
    }
  }
  return { cards, grantedWeek: week, newRest };
}
