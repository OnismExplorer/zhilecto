/**
 * Words after an answer (practice): praise, a nudge or comfort. Short lines without a closing
 * full stop, so they read like a voice beside you rather than a verdict. The same seed always
 * picks the same line (no flicker on re-render).
 */
const PRAISE = ["答对了，干得漂亮", "稳稳拿下", "思路清晰，继续保持", "完美命中", "这一题你已经吃透了", "又拾起一个知识点", "漂亮，节奏很好"];
const PARTIAL = ["差一点点，看看漏了哪一块", "已经对了一大半，补上细节就完美了", "方向是对的，再细一点就好"];
const COMFORT = ["没关系，错过一次会记得更牢", "答错正是最好的学习时机", "别灰心，看看解析就明白了", "这题有点绕，下次一定能拿下", "先记住正确答案，下次它就是你的了"];

function pick(list: string[], seed: string) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

export type FeedbackTone = "right" | "partial" | "wrong";

export function feedbackTone(correct: boolean | null, score: number | null): FeedbackTone {
  return correct ? "right" : (score ?? 0) > 0 ? "partial" : "wrong";
}

export function feedbackLine(tone: FeedbackTone, seed: string) {
  return pick(tone === "right" ? PRAISE : tone === "partial" ? PARTIAL : COMFORT, seed);
}

/** The second line: what happens next. */
export function feedbackHint(tone: FeedbackTone, score: number | null) {
  if (tone === "right") return "熟练度已自动记录";
  if (tone === "partial") return `得分 ${Math.round((score ?? 0) * 100)}%，已收进错题本`;
  return "已收进错题本，再答对两次就会移出";
}

export function streakLine(n: number) {
  return n >= 10 ? `连对 ${n} 题，势不可挡` : n >= 5 ? `连对 ${n} 题，手感火热` : `连对 ${n} 题`;
}
