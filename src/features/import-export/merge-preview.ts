import type { DuplicateDecision } from "./csv";

type Counts = { questions: number; knowledge_items: number; study_plans: number; job_applications: number; resumes: number; resume_talks: number; interview_sessions: number; exams: number };

export type MergeAdd = { key: keyof Counts; label: string; unit: string; n: number; always: boolean };

/**
 * What a merge restore will add, per kind, before it is confirmed. The duplicate choice only
 * applies to questions and knowledge items; plans, finished interviews and exams in the backup are
 * always added as new records (they have no natural key to match on), so the same backup merged
 * twice adds them twice — said here, next to the confirm button.
 */
export function mergeAdds(counts: Counts, matches: { questions: number; knowledge: number }, duplicates: DuplicateDecision): MergeAdd[] {
  const keepBoth = duplicates === "keep_both";
  return [
    { key: "questions", label: "题目", unit: "道", n: keepBoth ? counts.questions : Math.max(0, counts.questions - matches.questions), always: false },
    { key: "knowledge_items", label: "知识点", unit: "条", n: keepBoth ? counts.knowledge_items : Math.max(0, counts.knowledge_items - matches.knowledge), always: false },
    { key: "study_plans", label: "学习计划", unit: "个", n: counts.study_plans, always: true },
    { key: "job_applications", label: "求职投递", unit: "条", n: counts.job_applications, always: true },
    { key: "resumes", label: "简历", unit: "份", n: counts.resumes, always: true },
    { key: "resume_talks", label: "简历深挖", unit: "场", n: counts.resume_talks, always: true },
    { key: "interview_sessions", label: "模拟面试", unit: "场", n: counts.interview_sessions, always: true },
    { key: "exams", label: "考试", unit: "场", n: counts.exams, always: true },
  ];
}
