import { VERDICTS, type Verdict } from "@/lib/coding-task";

/** One judged answer to a coding question: a submission in practice, or the answer of an exam. */
export type JudgedSubmission = {
  id: string;
  questionId: string;
  /** Submissions to the same question of one practice session belong together. */
  taskId: string;
  attempt: number;
  language: string;
  verdict: Verdict;
  passed: number;
  total: number;
  /** Time spent on the question up to this submission. */
  spentMs: number | null;
  at: Date;
  examId: string | null;
};
export type CodingQuestionInfo = { id: string; title: string; topicId: string | null; topicName: string | null; difficulty: "easy" | "medium" | "hard"; tags: string[] };

export type CodingTotals = {
  /** Questions with a submission, and those with an accepted one. */
  tried: number;
  solved: number;
  submissions: number;
  accepted: number;
  /** Share of first attempts that were accepted (null without any). */
  firstTry: number | null;
  /** Submissions it took until the first accepted one, on average. */
  attemptsToPass: number | null;
  /** Time spent until the first accepted submission. */
  medianMs: number | null;
};
export type CodingGroup = CodingTotals & { key: string; name: string };
export type StuckQuestion = { id: string; title: string; failed: number; solved: boolean; verdict: Verdict };
export type CodingStats = {
  totals: CodingTotals;
  languages: CodingGroup[];
  topics: CodingGroup[];
  difficulties: CodingGroup[];
  tags: CodingGroup[];
  /** Submissions that were not accepted, by verdict (most frequent first). */
  errors: { verdict: Verdict; count: number }[];
  /** Questions with at least two failed submissions: unsolved ones first. */
  stuck: StuckQuestion[];
};

/** An average number of submissions ("1.5 次"). */
export const attempts = (n: number) => `${Number(n.toFixed(1))} 次`;

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function totalsOf(rows: JudgedSubmission[]): CodingTotals {
  const tried = new Set<string>(), solved = new Set<string>();
  // The first accepted submission of each task.
  const passes = new Map<string, JudgedSubmission>();
  let accepted = 0, first = 0, firstOk = 0;
  for (const r of rows) {
    const ok = r.verdict === "AC";
    tried.add(r.questionId);
    if (r.attempt === 1) {
      first++;
      if (ok) firstOk++;
    }
    if (!ok) continue;
    accepted++;
    solved.add(r.questionId);
    const before = passes.get(r.taskId);
    if (!before || r.attempt < before.attempt) passes.set(r.taskId, r);
  }
  const firsts = [...passes.values()];
  return {
    tried: tried.size,
    solved: solved.size,
    submissions: rows.length,
    accepted,
    firstTry: first ? firstOk / first : null,
    attemptsToPass: firsts.length ? firsts.reduce((n, r) => n + r.attempt, 0) / firsts.length : null,
    medianMs: median(firsts.flatMap((r) => (r.spentMs === null ? [] : [r.spentMs]))),
  };
}

const LEVELS = ["easy", "medium", "hard"] as const;
const LEVEL_NAME = { easy: "简单", medium: "中等", hard: "困难" } as const;
const rate = (g: CodingTotals) => (g.tried ? g.solved / g.tried : 0);

/** Statistics of coding answers; submissions to questions that are gone are left out. */
export function codingStats(all: JudgedSubmission[], questions: Map<string, CodingQuestionInfo>, languageName: (language: string) => string): CodingStats {
  const rows = all.filter((r) => questions.has(r.questionId));
  const group = (keysOf: (r: JudgedSubmission, q: CodingQuestionInfo) => { key: string; name: string }[]) => {
    const by = new Map<string, { name: string; rows: JudgedSubmission[] }>();
    for (const r of rows)
      for (const { key, name } of keysOf(r, questions.get(r.questionId)!)) {
        const g = by.get(key);
        if (g) g.rows.push(r);
        else by.set(key, { name, rows: [r] });
      }
    return [...by].map(([key, g]) => ({ key, name: g.name, ...totalsOf(g.rows) }));
  };
  // Where the most is left to do comes first.
  const weakest = (a: CodingGroup, b: CodingGroup) => rate(a) - rate(b) || b.tried - a.tried || a.name.localeCompare(b.name, "zh");
  const failures = rows.filter((r) => r.verdict !== "AC");
  const stuck = new Map<string, { failed: number; last: JudgedSubmission }>();
  for (const r of failures) {
    const s = stuck.get(r.questionId);
    stuck.set(r.questionId, { failed: (s?.failed ?? 0) + 1, last: s && s.last.at >= r.at ? s.last : r });
  }
  const solved = new Set(rows.flatMap((r) => (r.verdict === "AC" ? [r.questionId] : [])));
  return {
    totals: totalsOf(rows),
    languages: group((r) => [{ key: r.language, name: languageName(r.language) }]).sort((a, b) => b.submissions - a.submissions || a.name.localeCompare(b.name)),
    topics: group((_, q) => [{ key: q.topicId ?? "none", name: q.topicName ?? "未分类" }]).sort(weakest),
    difficulties: group((_, q) => [{ key: q.difficulty, name: LEVEL_NAME[q.difficulty] }]).sort((a, b) => LEVELS.indexOf(a.key as "easy") - LEVELS.indexOf(b.key as "easy")),
    tags: group((_, q) => q.tags.map((t) => ({ key: t, name: t }))).sort(weakest),
    errors: VERDICTS.filter((v) => v !== "AC")
      .map((verdict) => ({ verdict, count: failures.filter((r) => r.verdict === verdict).length }))
      .filter((e) => e.count)
      .sort((a, b) => b.count - a.count),
    stuck: [...stuck]
      .filter(([, s]) => s.failed >= 2)
      .map(([id, s]) => ({ id, title: questions.get(id)!.title, failed: s.failed, solved: solved.has(id), verdict: s.last.verdict }))
      .sort((a, b) => Number(a.solved) - Number(b.solved) || b.failed - a.failed)
      .slice(0, 8),
  };
}
