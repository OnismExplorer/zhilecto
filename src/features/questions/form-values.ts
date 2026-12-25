import type { PickerItem } from "@/components/forms/link-picker";
import { repeatsBoard, type AnswerKey, type BlankKey, type ChoiceOption, type CodingKey, type CodingLanguage, type DesignKey, type OrderingKey, type OutputKey, type QuestionType } from "@/lib/question-types";
import { EMPTY_BOARD, isEmptyBoard, type Board } from "@/lib/design-board";
import type { Difficulty } from "@/lib/validation/schemas";
import type { EditableQuestion } from "./service";
import { starterSource, type Checker, type CodingCase, type CodingStyle, type Comparison, type SqlDialect } from "@/lib/coding-task";
import type { Signature } from "@/lib/coding-signature";

/** Form values shared by server pages (initial data) and the client form. */
export type QuestionFormValues = {
  title: string;
  judgeCases: CodingCase[];
  codingMode: "acm" | "oi";
  codingTimeLimitMs: number;
  codingMemoryLimitMb: number;
  codingComparison: Comparison;
  /** Used when codingComparison is "checker". */
  codingChecker: Checker;
  codingSamples: CodingCase[];
  /** How answers are called: standard input / output, a function, or a SQL query. */
  codingStyle: CodingStyle;
  /** SQL: rows must come in the expected order. */
  codingSqlOrdered: boolean;
  codingSqlDialect: SqlDialect;
  /** Function style: names and types (null: JavaScript, TypeScript and Python only). */
  codingSignature: Signature | null;
  /** 代码输出题: the snippet and what it prints. */
  outputLanguage: OutputKey["language"];
  outputCode: string;
  outputExpected: string;
  /** 系统设计题: the reference board. */
  designBoard: Board;
  type: QuestionType;
  prompt: string;
  /** Choice options (single / multiple). */
  options: ChoiceOption[];
  /** Correct option ids (one for single choice). */
  correct: string[];
  judge: boolean | null;
  /** One entry per blank: accepted answers separated by "|". */
  blanks: string[];
  blankOrdered: boolean;
  blankCaseSensitive: boolean;
  /** Choice questions: keep the authored option order in practice and exams. */
  optionsFixed: boolean;
  codingLanguage: CodingLanguage;
  codingStarter: string;
  keyPointsMd: string;
  answerMd: string;
  personalAnswerMd: string;
  pitfallsMd: string;
  topic: string;
  tags: string[];
  difficulty: Difficulty;
  sourceUrl: string;
  sourceNote: string;
  externalId: string;
  knowledge: PickerItem[];
};

export const newOptionId = () => Math.random().toString(36).slice(2, 8);

const defaultOptions = (): ChoiceOption[] => ["", "", "", ""].map((md) => ({ id: newOptionId(), md }));

export const EMPTY_QUESTION: QuestionFormValues = {
  title: "", judgeCases: [], codingMode: "acm", codingTimeLimitMs: 2000,
  codingMemoryLimitMb: 250, codingComparison: "tokens", codingChecker: { language: "python", code: "" }, codingSamples: [],
  codingStyle: "stdio", codingSqlOrdered: false, codingSqlDialect: "sqlite", codingSignature: null,
  outputLanguage: "javascript", outputCode: "", outputExpected: "", designBoard: EMPTY_BOARD,
  type: "essay",
  prompt: "",
  options: [],
  correct: [],
  judge: null,
  blanks: [""],
  blankOrdered: true,
  blankCaseSensitive: false,
  optionsFixed: false,
  codingLanguage: "javascript",
  codingStarter: "",
  keyPointsMd: "",
  answerMd: "",
  personalAnswerMd: "",
  pitfallsMd: "",
  topic: "",
  tags: [],
  difficulty: "medium",
  sourceUrl: "",
  sourceNote: "",
  externalId: "",
  knowledge: [],
};

/** Switching type keeps compatible data (e.g. options between single and multiple). */
export function withType(v: QuestionFormValues, type: QuestionType): QuestionFormValues {
  const next = { ...v, type };
  if ((type === "single" || type === "multiple" || type === "ordering") && v.options.length < 2) next.options = defaultOptions();
  if (type === "single") next.correct = v.correct.slice(0, 1);
  return next;
}

export function typeFieldsToPayload(v: QuestionFormValues): { options: ChoiceOption[] | null; answerKey: AnswerKey | null } {
  switch (v.type) {
    case "single":
      return { options: v.options, answerKey: v.correct[0] ? { correct: v.correct[0], ...(v.optionsFixed ? { fixedOrder: true } : {}) } : null };
    case "multiple":
      return { options: v.options, answerKey: { correct: v.correct, ...(v.optionsFixed ? { fixedOrder: true } : {}) } };
    case "judge":
      return { options: null, answerKey: v.judge === null ? null : { correct: v.judge } };
    case "blank":
      return {
        options: null,
        answerKey: {
          blanks: v.blanks.map((b) => b.split("|").map((s) => s.trim()).filter(Boolean)),
          ordered: v.blankOrdered,
          caseSensitive: v.blankCaseSensitive,
        },
      };
    case "coding":
      return { options: null, answerKey: { language: v.codingLanguage, starter: starterSource(v.codingStarter), starterMd: v.codingStarter,
        mode: v.codingMode, timeLimitMs: v.codingTimeLimitMs, memoryLimitMb: v.codingMemoryLimitMb,
        ...(v.codingStyle !== "stdio" ? { style: v.codingStyle } : {}), ...(v.codingStyle === "sql" && v.codingSqlOrdered ? { sqlOrdered: true } : {}),
        ...(v.codingStyle === "sql" && v.codingSqlDialect !== "sqlite" ? { sqlDialect: v.codingSqlDialect } : {}), ...(v.codingStyle === "function" && v.codingSignature ? { signature: v.codingSignature } : {}),
        comparison: v.codingStyle === "stdio" ? v.codingComparison : "tokens",
        ...(v.codingStyle === "stdio" && v.codingComparison === "checker" ? { checker: v.codingChecker } : {}), samples: v.codingSamples } };
    case "ordering":
      // The items are written in their correct order.
      return { options: v.options, answerKey: { order: v.options.map((o) => o.id) } };
    case "output":
      return { options: null, answerKey: { language: v.outputLanguage, code: v.outputCode, expected: v.outputExpected } };
    case "design":
      return { options: null, answerKey: { board: isEmptyBoard(v.designBoard) ? null : v.designBoard } };
    default:
      return { options: null, answerKey: null };
  }
}

type TypeFields = Pick<
  QuestionFormValues,
  "type" | "options" | "correct" | "judge" | "blanks" | "blankOrdered" | "blankCaseSensitive" | "optionsFixed" | "codingLanguage" | "codingStarter" | "codingMode" | "codingTimeLimitMs" | "codingMemoryLimitMb" | "codingComparison" | "codingChecker" | "codingSamples" | "codingStyle" | "codingSqlOrdered" | "codingSqlDialect" | "codingSignature" | "outputLanguage" | "outputCode" | "outputExpected" | "designBoard"
>;

/** The type-specific form fields for stored type data (questions and shared-bank questions). */
export function typeFieldsFromData(type: QuestionType, options: ChoiceOption[] | null, key: AnswerKey | null): TypeFields {
  const blank = type === "blank" ? (key as BlankKey) : null;
  const coding = type === "coding" ? (key as CodingKey) : null;
  const output = type === "output" ? (key as OutputKey | null) : null;
  const order = type === "ordering" ? (key as OrderingKey | null)?.order : null;
  const pos = new Map((order ?? []).map((id, i) => [id, i]));
  return {
    type,
    options: order ? [...(options ?? [])].sort((a, b) => (pos.get(a.id) ?? 99) - (pos.get(b.id) ?? 99)) : (options ?? []),
    correct: type === "single" ? [(key as { correct: string }).correct] : type === "multiple" ? [...(key as { correct: string[] }).correct] : [],
    judge: type === "judge" ? (key as { correct: boolean }).correct : null,
    blanks: blank ? blank.blanks.map((b) => b.join(" | ")) : [""],
    blankOrdered: blank?.ordered ?? true,
    blankCaseSensitive: blank?.caseSensitive ?? false,
    optionsFixed: (type === "single" || type === "multiple") && !!(key as { fixedOrder?: boolean } | null)?.fixedOrder,
    codingLanguage: (coding?.language ?? "javascript") as CodingLanguage,
    codingStarter: coding?.starterMd ?? (coding?.starter ? "```" + coding.language + "\n" + coding.starter + "\n```" : ""),
    codingMode: coding?.mode ?? "oi",
    codingTimeLimitMs: coding?.timeLimitMs ?? 2000,
    codingMemoryLimitMb: coding?.memoryLimitMb ?? 250,
    codingComparison: coding?.comparison ?? "tokens",
    codingChecker: coding?.checker ?? { language: "python", code: "" },
    codingSamples: coding?.samples ?? [],
    codingStyle: coding?.style ?? "stdio",
    codingSqlOrdered: coding?.sqlOrdered ?? false,
    codingSqlDialect: coding?.sqlDialect ?? "sqlite",
    codingSignature: coding?.signature ?? null,
    outputLanguage: output?.language ?? "javascript",
    outputCode: output?.code ?? "",
    outputExpected: output?.expected ?? "",
    designBoard: (type === "design" ? (key as DesignKey | null)?.board : null) ?? EMPTY_BOARD,
  };
}

export function questionToFormValues(q: EditableQuestion): QuestionFormValues {
  return {
    ...typeFieldsFromData(q.type, q.options, q.answerKey),
    title: q.title ?? "", judgeCases: q.judgeCases,
    prompt: q.prompt,
    keyPointsMd: q.keyPointsMd,
    // Written again from the board when saved, which may change here.
    answerMd: repeatsBoard(q) ? "" : q.answerMd,
    personalAnswerMd: q.personalAnswerMd,
    pitfallsMd: q.pitfallsMd,
    topic: q.topicName ?? "",
    tags: q.tags.map((t) => t.name),
    difficulty: q.difficulty,
    sourceUrl: q.sourceUrl ?? "",
    sourceNote: q.sourceNote ?? "",
    externalId: q.externalId ?? "",
    knowledge: q.knowledge.map((k) => ({ id: k.id, label: k.title })),
  };
}
