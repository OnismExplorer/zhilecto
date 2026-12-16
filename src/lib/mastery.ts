import type { LabelColor } from "@/lib/taxonomy";

/**
 * Mastery by topic and by tag after a practice session or exam: the average score of the
 * questions each one covers (objective questions by their grade, open ones by the self-rating),
 * with the knowledge items behind them, weakest first.
 */
export type MasteryInput = {
  questionId: string;
  prompt: string;
  topicId: string | null;
  topicName: string | null;
  topicColor: LabelColor | null;
  tags: { id: string; name: string; color: LabelColor | null }[];
  knowledge: { id: string; title: string }[];
  /** 0–1, or null when not counted (skipped, not graded yet). */
  score: number | null;
  wrong: boolean;
};

export type MasteryKnowledge = { id: string; title: string; questions: number; wrong: number };
export type MasteryGroup = {
  key: string;
  kind: "topic" | "tag";
  /** null: 未分类. */
  id: string | null;
  name: string;
  color: LabelColor | null;
  total: number;
  scored: number;
  /** 0–1 average of the scored questions, or null when none was scored. */
  accuracy: number | null;
  correct: number;
  partial: number;
  wrong: number;
  knowledge: MasteryKnowledge[];
  wrongQuestions: { questionId: string; prompt: string }[];
};

function group(kind: "topic" | "tag", id: string | null, name: string, color: LabelColor | null): MasteryGroup {
  return { key: `${kind}:${id ?? "none"}`, kind, id, name, color, total: 0, scored: 0, accuracy: null, correct: 0, partial: 0, wrong: 0, knowledge: [], wrongQuestions: [] };
}

export function masteryGroups(items: MasteryInput[]): { topics: MasteryGroup[]; tags: MasteryGroup[] } {
  const topics = new Map<string, MasteryGroup & { sum: number }>();
  const tags = new Map<string, MasteryGroup & { sum: number }>();
  const add = (map: typeof topics, g: MasteryGroup, i: MasteryInput) => {
    const cur = map.get(g.key) ?? { ...g, sum: 0 };
    cur.total++;
    if (i.score !== null) {
      cur.scored++;
      cur.sum += i.score;
      if (i.score >= 1) cur.correct++;
      else if (i.score > 0) cur.partial++;
      else cur.wrong++;
    }
    if (i.wrong) cur.wrongQuestions.push({ questionId: i.questionId, prompt: i.prompt });
    for (const k of i.knowledge) {
      const hit = cur.knowledge.find((x) => x.id === k.id);
      if (hit) {
        hit.questions++;
        if (i.wrong) hit.wrong++;
      } else cur.knowledge.push({ id: k.id, title: k.title, questions: 1, wrong: i.wrong ? 1 : 0 });
    }
    map.set(g.key, cur);
  };
  for (const i of items) {
    add(topics, group("topic", i.topicId, i.topicName ?? "未分类", i.topicColor), i);
    for (const t of i.tags) add(tags, group("tag", t.id, t.name, t.color), i);
  }
  const finish = (map: typeof topics) =>
    [...map.values()]
      .map(({ sum, ...g }) => ({ ...g, accuracy: g.scored ? sum / g.scored : null, knowledge: g.knowledge.sort((a, b) => b.wrong - a.wrong || b.questions - a.questions) }))
      .sort((a, b) => (a.accuracy ?? 2) - (b.accuracy ?? 2) || b.total - a.total || a.name.localeCompare(b.name, "zh-CN"));
  return { topics: finish(topics), tags: finish(tags) };
}

/** good ≥ 85%, hard ≥ 60%, again below (the same bands as the result ring). */
export const masteryTone = (a: number | null) => (a === null ? "none" : a >= 0.85 ? "good" : a >= 0.6 ? "hard" : "again");
