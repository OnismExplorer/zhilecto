/**
 * Results of a practice session or exam. Objective questions count with their automatic score
 * (partial credit for multiple choice / blanks); open questions count with the self-rating
 * (熟悉 1, 模糊 0.5, 不会 0). Skipped and unavailable questions are not counted.
 */
import { RATING_SCORE, type QuestionType } from "@/lib/question-types";
import type { Rating } from "@/lib/review/scheduler";

export type ScoredItem = {
  type: QuestionType;
  /** null: not graded automatically. */
  isCorrect: boolean | null;
  score: number | null;
  rating: Rating | null;
  counted: boolean;
};

export type Accuracy = {
  /** 0–1, or null when nothing was answered. */
  accuracy: number | null;
  answered: number;
  correct: number;
  partial: number;
  wrong: number;
  /** Open questions counted through the self-rating. */
  selfAssessed: number;
  /** Graded automatically (objective questions). */
  graded: number;
  /** The self-ratings among the counted, by rating. */
  self: Record<Rating, number>;
};

/** The 0–1 score of one counted item (null when it does not count or has no grade yet). */
export function itemScore(i: ScoredItem): number | null {
  if (!i.counted) return null;
  if (i.isCorrect !== null) return i.score ?? (i.isCorrect ? 1 : 0);
  return i.rating ? RATING_SCORE[i.rating] : null;
}

export function computeAccuracy(items: ScoredItem[]): Accuracy {
  let sum = 0;
  const out: Accuracy = { accuracy: null, answered: 0, correct: 0, partial: 0, wrong: 0, selfAssessed: 0, graded: 0, self: { again: 0, hard: 0, good: 0 } };
  for (const i of items) {
    if (!i.counted) continue;
    let s: number | null = null;
    if (i.isCorrect !== null) {
      s = i.score ?? (i.isCorrect ? 1 : 0);
      out.graded++;
    } else if (i.rating) {
      s = RATING_SCORE[i.rating];
      out.selfAssessed++;
      out.self[i.rating]++;
    }
    if (s === null) continue;
    out.answered++;
    sum += s;
    if (s >= 1) out.correct++;
    else if (s > 0) out.partial++;
    else out.wrong++;
  }
  out.accuracy = out.answered ? sum / out.answered : null;
  return out;
}

const MESSAGES: [number, string, string[]][] = [
  [0.95, "近乎完美", ["这些知识已经被你牢牢拾起，保持这份专注，面试时它就是你的底气", "几乎全对，可以去挑战更难的专题，或者来一场模拟面试"]],
  [0.85, "非常出色", ["扎实又稳定，继续保持这个节奏", "大部分要点都拿下了，剩下的几道值得再看一眼"]],
  [0.7, "稳步前进", ["底子已经不错，把下面的错题再过一遍就会更稳", "进步看得见，复盘几道错题，下一次正确率会更高"]],
  [0.5, "渐入佳境", ["一半以上已经掌握，错题本会帮你把薄弱处补上", "方向是对的，先从错题关联的知识点开始复盘"]],
  [0, "继续加油", ["别灰心，每一道错题都是下一次答对的起点，先从下面的复盘开始", "学习本来就是从不会到会，挑一个专题慢慢把它拾起来"]],
];

/**
 * For a set rated only by oneself: how well it is held, not right or wrong. 不会 is part of
 * learning (it comes back soon), so the words point at the next review rather than at mistakes.
 */
export function masteryMessage(a: Accuracy): { title: string; text: string } {
  const m = a.accuracy ?? 0;
  if (m >= 0.85) return { title: "掌握得不错", text: "这些题会隔得更久再出现，把时间留给还不熟的内容" };
  if (m >= 0.5) return { title: "有印象了", text: "模糊的题明天左右再见一次，多过几遍就会熟" };
  return { title: "先记住要点", text: "选「不会」很正常：这些题今天稍后就会再出现，到时再试着回答一次" };
}

/** An encouraging line for the result (stable for the same seed). */
export function resultMessage(accuracy: number | null, seed = ""): { title: string; text: string } {
  if (accuracy === null) return { title: "已经结束", text: "这次没有需要计分的作答，随时可以再来一组" };
  const [, title, texts] = MESSAGES.find(([min]) => accuracy >= min)!;
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { title, text: texts[h % texts.length] };
}
