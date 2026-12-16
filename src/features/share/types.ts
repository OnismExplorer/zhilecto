/** Share card snapshots (shared by the server, the canvas renderer and the public page). */

/** The card's colours: the default morning, or a theme bought with points (积分商城). */
export type CardThemeName = "" | "dusk" | "night";

export type ShareKind = "weekly" | "practice" | "exam" | "recap" | "garden";

/** A week of study (Monday to Sunday, local time). */
export type WeeklyCard = {
  kind: "weekly";
  theme?: CardThemeName;
  name: string;
  from: string;
  to: string;
  /** Ratings, card reviews and exam answers per day, Monday first. */
  days: number[];
  total: number;
  activeDays: number;
  /** Ratings of 熟悉 (familiar) during the week. */
  familiar: number;
  /** Distinct questions practised. */
  questions: number;
  streak: number;
  topics: { name: string; count: number }[];
};

/** A finished practice session. */
export type PracticeCard = {
  kind: "practice";
  theme?: CardThemeName;
  name: string;
  date: string;
  /** Questions answered and rated. */
  total: number;
  /** Rated 熟悉. */
  familiar: number;
  /** Share of objective answers that were right (0–1), null without any. */
  accuracy: number | null;
  elapsedMs: number;
  topics: { name: string; count: number }[];
};

/** A submitted exam. */
export type ExamCard = {
  kind: "exam";
  theme?: CardThemeName;
  name: string;
  date: string;
  title: string;
  /** Out of 100 (points per type applied), null while open answers wait for a rating. */
  score: number | null;
  total: number;
  correct: number;
  elapsedMs: number | null;
  topics: { name: string; count: number }[];
};

/** A month or a year of study (local time), the 学习回顾. */
export type RecapCard = {
  kind: "recap";
  theme?: CardThemeName;
  name: string;
  period: "month" | "year";
  /** "2026-10" or "2026". */
  key: string;
  from: string;
  /** The last day counted: the period's end, or today while it is still running. */
  to: string;
  /** True while the period is still running (the recap covers it so far). */
  ongoing: boolean;
  /** Ratings, card reviews and exam answers: per day of a month, per month of a year. */
  series: number[];
  total: number;
  activeDays: number;
  /** Days in the period so far. */
  days: number;
  /** Distinct questions practised. */
  questions: number;
  /** Ratings of 熟悉. */
  familiar: number;
  /** Questions added. */
  added: number;
  /** Exams handed in. */
  exams: number;
  /** The longest run of consecutive study days within the period. */
  bestStreak: number;
  busiest: { day: string; count: number } | null;
  /** The local hour most ratings were made in (0–23), null without ratings. */
  peakHour: number | null;
  topics: { name: string; count: number }[];
};

/** A month of the 拾光日历 as a garden: what grew each day. */
export type GardenCard = {
  kind: "garden";
  theme?: CardThemeName;
  name: string;
  /** "2026-12". */
  month: string;
  /** What grows (the shop's 修竹, 寒梅, 樱; "" the house plant). */
  plant: string;
  goal: number;
  /** Each day of the month: study count, and whether a 休息卡 covered it. */
  days: { count: number; rest?: boolean }[];
  /** The last day counted ("YYYY-MM-DD"): days after it have not come yet. */
  to: string;
  /** Days with study, days at the goal, days in bloom, the longest run, sunny weeks. */
  picked: number;
  reached: number;
  bloomed: number;
  best: number;
  sunnyWeeks: number;
};

export type ShareCardData = WeeklyCard | PracticeCard | ExamCard | RecapCard | GardenCard;
