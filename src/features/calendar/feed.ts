import { shiftDay } from "@/features/engagement/streak";
import type { IcsEvent } from "@/lib/ics";
import { localTime } from "@/lib/time";

export type CalendarOptions = {
  reviews: boolean;
  plans: boolean;
  /** 求职进度: the interviews with a time. */
  interviews: boolean;
  challenge: boolean;
  /** When the review stands in the day ("20:00"), or "" for a whole-day entry. */
  time: string;
  /** Ask the calendar app for a reminder. */
  alarm: boolean;
};
export const CALENDAR_DEFAULTS: CalendarOptions = { reviews: true, plans: true, interviews: true, challenge: true, time: "", alarm: false };
/** How many days ahead the feed goes, and how often it asks to be read again. */
export const FEED_DAYS = 30;
export const REFRESH_HOURS = 4;

/** About a minute for a question and half of one for a card, in steps of five, from 10 minutes to two hours. */
export const reviewMinutes = (questions: number, cards: number) => Math.min(120, Math.max(10, Math.ceil((questions + cards / 2) / 5) * 5));

export type FeedData = {
  days: { date: string; questions: number; cards: number }[];
  overdue: number;
  plans: { id: string; name: string; targetRole: string; targetDate: string }[];
  rounds: { id: string; jobId: string; company: string; role: string; name: string; startsAt: Date; minutes: number; mode: string; place: string }[];
  /** The last day of this week's challenge, while it is still to be done. */
  challengeEnds: string | null;
};

/** The events of the feed: how much falls due each day, the plans' target dates, the interviews, the weekly challenge. */
export function feedEvents(data: FeedData, o: CalendarOptions, { tz, site, id }: { tz: string; site: string; id: string }): IcsEvent[] {
  const events: IcsEvent[] = [];
  const uid = (name: string) => `${name}-${id}@zhilecto`;
  // A whole-day entry is remembered the evening before: 20:00.
  const eve = o.alarm ? 240 : null;
  if (o.reviews) {
    data.days.forEach((d, i) => {
      if (!d.questions && !d.cards) return;
      const what = [d.questions && `${d.questions} 题`, d.cards && `${d.cards} 张卡片`].filter(Boolean).join("、");
      const minutes = reviewMinutes(d.questions, d.cards);
      events.push({
        uid: uid(`review-${d.date}`),
        title: `复习 ${what}`,
        description: [i === 0 && data.overdue ? `其中 ${data.overdue} 项之前就到期了。` : "", `按每题约 1 分钟，大约 ${minutes} 分钟。复习之后，后面几天的数量会变。`, `${site}/today`].filter(Boolean).join("\n"),
        url: `${site}/today`,
        at: o.time ? { start: localTime(d.date, o.time, tz), minutes } : { day: d.date },
        // A reminder every evening about tomorrow's review would only be noise.
        alarm: o.alarm && o.time ? 0 : null,
      });
    });
  }
  if (o.plans) {
    for (const p of data.plans) {
      events.push({
        uid: uid(`plan-${p.id}`),
        title: `${p.name}（目标日）`,
        description: [p.targetRole && `目标：${p.targetRole}`, `${site}/plans/${p.id}`].filter(Boolean).join("\n"),
        url: `${site}/plans/${p.id}`,
        at: { day: p.targetDate },
        alarm: eve,
      });
    }
  }
  if (o.interviews) {
    for (const r of data.rounds) {
      events.push({
        uid: uid(`round-${r.id}`),
        title: `${r.company} ${r.name}`,
        description: [r.role, [r.mode, r.place].filter(Boolean).join("："), `${site}/jobs/${r.jobId}`].filter(Boolean).join("\n"),
        url: `${site}/jobs/${r.jobId}`,
        at: { start: r.startsAt, minutes: r.minutes },
        alarm: o.alarm ? 60 : null,
      });
    }
  }
  if (o.challenge && data.challengeEnds) {
    events.push({ uid: uid(`challenge-${shiftDay(data.challengeEnds, -6)}`), title: "本周挑战今天截止", description: `5 道题，15 分钟。\n${site}/challenge`, url: `${site}/challenge`, at: { day: data.challengeEnds }, alarm: eve });
  }
  return events;
}
