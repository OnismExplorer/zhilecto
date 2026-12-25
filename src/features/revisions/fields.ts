import { boardText } from "@/lib/design-board";
import type { AnswerKey, ChoiceOption, DesignKey, QuestionType } from "@/lib/question-types";
import { TYPE_LABEL } from "@/lib/question-types";
import { DIFFICULTY_LABEL } from "@/lib/validation/schemas";
import type { KnowledgeSnapshot, QuestionSnapshot } from "./service";

/** A snapshot as labelled, readable text fields, in reading order, for comparing two versions. */
export type Field = { key: string; label: string; text: string; multiline: boolean };

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function optionsText(options: ChoiceOption[] | null) {
  return (options ?? []).map((o, i) => `${LETTERS[i] ?? i + 1}. ${o.md}`).join("\n");
}

function answerKeyText(type: QuestionType, options: ChoiceOption[] | null, key: AnswerKey | null) {
  if (!key) return "";
  const letter = (id: string) => {
    const i = (options ?? []).findIndex((o) => o.id === id);
    return i >= 0 ? (LETTERS[i] ?? String(i + 1)) : id;
  };
  const k = key as Record<string, unknown>;
  if (type === "single" && typeof k.correct === "string") return letter(k.correct);
  if (type === "multiple" && Array.isArray(k.correct)) return (k.correct as string[]).map(letter).join("、");
  if (type === "judge" && typeof k.correct === "boolean") return k.correct ? "正确" : "错误";
  if (type === "blank" && Array.isArray(k.blanks)) {
    return (k.blanks as unknown[]).map((b, i) => `第 ${i + 1} 空：${Array.isArray(b) ? (b as string[]).join(" / ") : String(b)}`).join("\n");
  }
  if (type === "ordering" && Array.isArray(k.order)) {
    return (k.order as string[]).map((id, i) => `${i + 1}. ${(options ?? []).find((o) => o.id === id)?.md ?? id}`).join("\n");
  }
  if (type === "output" && typeof k.code === "string") return `代码（${String(k.language)}）：\n${k.code}\n\n输出：\n${String(k.expected ?? "")}`;
  if (type === "design") return boardText((key as DesignKey).board) || "（没有参考架构图）";
  return JSON.stringify(key, null, 2);
}

export function questionFields(s: QuestionSnapshot): Field[] {
  const objective = s.type !== "essay" && s.type !== "coding" && s.type !== "design";
  return [
    { key: "title", label: "标题", text: s.title, multiline: false },
    { key: "type", label: "题型", text: TYPE_LABEL[s.type] ?? s.type, multiline: false },
    { key: "prompt", label: "题干", text: s.prompt, multiline: true },
    ...(objective ? [{ key: "options", label: "选项", text: optionsText(s.options), multiline: true }] : []),
    ...(s.type !== "essay" ? [{ key: "answerKey", label: s.type === "coding" ? "样例与设置" : s.type === "design" ? "参考架构图" : "正确答案", text: answerKeyText(s.type, s.options, s.answerKey), multiline: true }] : []),
    { key: "keyPointsMd", label: "核心要点", text: s.keyPointsMd, multiline: true },
    { key: "answerMd", label: s.type === "essay" ? "完整答案" : "解析", text: s.answerMd, multiline: true },
    { key: "pitfallsMd", label: "易错提醒", text: s.pitfallsMd, multiline: true },
    { key: "personalAnswerMd", label: "我的回答", text: s.personalAnswerMd, multiline: true },
    { key: "difficulty", label: "难度", text: DIFFICULTY_LABEL[s.difficulty as keyof typeof DIFFICULTY_LABEL] ?? s.difficulty, multiline: false },
    { key: "topic", label: "专题", text: s.topic || "未分类", multiline: false },
    { key: "tags", label: "标签", text: s.tags.join("、"), multiline: false },
    { key: "sourceUrl", label: "来源链接", text: s.sourceUrl ?? "", multiline: false },
    { key: "sourceNote", label: "来源说明", text: s.sourceNote ?? "", multiline: false },
  ];
}

export function knowledgeFields(s: KnowledgeSnapshot): Field[] {
  return [
    { key: "title", label: "标题", text: s.title, multiline: false },
    { key: "summary", label: "一句话总结", text: s.summary, multiline: false },
    { key: "bodyMd", label: "正文", text: s.bodyMd, multiline: true },
    { key: "topic", label: "专题", text: s.topic || "未分类", multiline: false },
    { key: "tags", label: "标签", text: s.tags.join("、"), multiline: false },
    { key: "sourceUrl", label: "来源链接", text: s.sourceUrl ?? "", multiline: false },
    { key: "sourceNote", label: "来源说明", text: s.sourceNote ?? "", multiline: false },
  ];
}
