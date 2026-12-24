import "server-only";
import { withUser } from "@/lib/db";
import { getJudge } from "@/lib/judge";
import { watchJudge, type JudgeProgress } from "@/lib/judge/progress";
import { judgeRoute } from "@/lib/coding-languages";
import type { CodingKey } from "@/lib/question-types";
import { publishChange } from "@/lib/realtime";
import { pushToDevices } from "@/features/engagement/reminders";
import { notify } from "@/features/notifications/service";
import { judgeQuestionCode, serverJudgeLanguages } from "@/features/questions/coding-judge";
import { addGrades, codingAnswers, endJudging, saveJudging } from "./service";

/** Where an exam's coding answer in `language` is judged now: the judge service, the browser, or neither. */
export function examRoute(language: string, key: CodingKey) {
  const languages = serverJudgeLanguages();
  return judgeRoute(languages.length ? "server" : "browser", language, languages, key.style);
}

type Answer = Awaited<ReturnType<typeof codingAnswers>>[number];

/** The answers the judge service can grade. */
export function forJudge<T extends Pick<Answer, "response" | "answerKey">>(answers: T[]): T[] {
  if (!getJudge().available) return [];
  return answers.filter((a) => a.response?.kind === "code" && a.response.code.trim() && a.answerKey && examRoute(a.response.language ?? a.answerKey.language, a.answerKey) === "server");
}

/** Worth a notification only when it took long enough to go and do something else. */
const NOTIFY_AFTER_MS = 8000;
const SAVE_EVERY_MS = 2000, ALIVE_EVERY_MS = 20_000;

/**
 * Judges the coding answers of a submitted exam that was marked with beginJudging(), after the
 * response: each grade is saved as it comes, and the exam says how far it is. An answer that cannot
 * be judged is left for a self-rating. When nobody is watching at the end, the account is notified.
 */
export async function judgeExam(userId: string, examId: string, { notifyAfterMs = NOTIFY_AFTER_MS } = {}): Promise<void> {
  const started = Date.now();
  let progress: JudgeProgress & { answer: number; answers: number } | null = null;
  let changed = false, savedAt = Date.now(), saving: Promise<unknown> | null = null;
  const beat = setInterval(() => {
    if (!progress || saving || !(changed || Date.now() - savedAt >= ALIVE_EVERY_MS)) return;
    changed = false;
    savedAt = Date.now();
    const now = progress;
    saving = withUser(userId, (tx) => saveJudging(tx, examId, now)).catch((err) => console.error("[exam] progress not saved", err)).finally(() => (saving = null));
  }, SAVE_EVERY_MS);
  const grades = { right: 0, judged: 0, all: 0 };
  try {
    const answers = forJudge(await withUser(userId, (tx) => codingAnswers(tx, examId)));
    grades.all = answers.length;
    for (const [n, a] of answers.entries()) {
      if (a.response?.kind !== "code") continue;
      const { code, language } = a.response;
      const report = (p: JudgeProgress) => {
        progress = { ...p, answer: n + 1, answers: answers.length };
        changed = true;
      };
      report({ done: 0, total: a.caseTotal });
      const grade = await watchJudge({ report }, () => judgeQuestionCode(userId, a.questionId, code, language)).catch((err) => void console.error("[exam] answer not judged", err));
      if (!grade) continue;
      grades.judged++;
      if (grade.correct) grades.right++;
      await withUser(userId, (tx) => addGrades(tx, userId, examId, new Map([[a.id, grade]])));
    }
  } finally {
    clearInterval(beat);
    await saving;
    const devices = await withUser(userId, async (tx) => {
      const exam = await endJudging(tx, examId);
      if (!exam || exam.watched || Date.now() - started < notifyAfterMs) return [];
      const left = grades.all - grades.judged;
      await notify(tx, userId, {
        kind: "exam",
        title: `「${exam.title}」的编程题判完了`,
        body: [
          grades.judged ? `${grades.judged} 道编程题答对 ${grades.right} 道` : null,
          left ? `${left} 道没能自动评测，需要自评` : null,
          exam.points.ratio === null ? null : `目前得分 ${Math.round(exam.points.ratio * 100)} / 100`,
        ].filter(Boolean).join("，") + "。",
        href: `/exams/${examId}`,
      });
      return tx<{ id: string; endpoint: string }[]>`SELECT id, endpoint FROM push_subscriptions WHERE ${tx.owner()}`;
    });
    await publishChange(userId);
    if (devices.length) await pushToDevices(userId, devices).catch((err) => console.error("[exam] push failed", err));
  }
}
