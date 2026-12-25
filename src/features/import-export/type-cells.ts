/**
 * Spreadsheet representation of question types (CSV / Excel template columns):
 *   type          essay | single | multiple | judge | blank | coding | ordering | output | design
 *                 (or 问答/单选/多选/判断/填空/编程/排序/代码输出/系统设计)
 *   option_a…j    choice options (Markdown, code allowed); ordering: the items in their correct order
 *   answer        single: B · multiple: AC (or A,C / A|C) · judge: 对/错, true/false, √/×
 *                 blank: alternatives with "|", blanks with "||" (e.g. "三次|3 次||四次")
 *   blank_ordered 否 / false / 0 = any order counts
 *                 output: what the snippet prints
 *                 design: empty, or the reference board as exported
 *   language, starter_code   coding questions; output: the snippet's language and code
 */
import { CODING_LANGUAGES, optionLetter, OUTPUT_LANGUAGES, QUESTION_TYPES, type AnswerKey, type BlankKey, type ChoiceOption, type CodingKey, type DesignKey, type OrderingKey, type OutputKey, type QuestionType } from "@/lib/question-types";

export const OPTION_COLUMNS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((l) => `option_${l}`);
export const TYPE_COLUMNS = ["type", ...OPTION_COLUMNS, "answer", "blank_ordered", "language", "starter_code"] as const;

const TYPE_ALIASES: Record<string, QuestionType> = {
  问答: "essay",
  问答题: "essay",
  简答: "essay",
  单选: "single",
  单选题: "single",
  多选: "multiple",
  多选题: "multiple",
  判断: "judge",
  判断题: "judge",
  填空: "blank",
  填空题: "blank",
  编程: "coding",
  编程题: "coding",
  排序: "ordering",
  排序题: "ordering",
  代码输出: "output",
  代码输出题: "output",
  输出: "output",
  系统设计: "design",
  系统设计题: "design",
};

export function typeFromCell(raw: string): QuestionType | null {
  const v = raw.trim().toLowerCase();
  if (!v) return "essay";
  if ((QUESTION_TYPES as readonly string[]).includes(v)) return v as QuestionType;
  return TYPE_ALIASES[raw.trim()] ?? null;
}

const FALSE = new Set(["否", "false", "0", "no", "n", "不区分"]);
const JUDGE_TRUE = new Set(["对", "正确", "是", "true", "t", "yes", "y", "√", "✓", "1"]);
const JUDGE_FALSE = new Set(["错", "错误", "否", "false", "f", "no", "n", "×", "✗", "x", "0"]);

/** Builds options and the answer key from template cells (validated afterwards by the schema). */
export function typeDataFromCells(type: QuestionType, cell: (c: string) => string): { options: unknown; answerKey: unknown } | { error: string; column: string } {
  const answer = cell("answer").trim();
  switch (type) {
    case "essay":
      return { options: null, answerKey: null };
    case "design":
      // The reference board travels as JSON, as exported; writing one by hand is not expected.
      if (!answer) return { options: null, answerKey: { board: null } };
      try {
        return { options: null, answerKey: { board: JSON.parse(answer) } };
      } catch {
        return { error: "系统设计题的 answer 列留空，或填导出文件里的画板数据", column: "answer" };
      }
    case "single":
    case "multiple": {
      const options: ChoiceOption[] = [];
      OPTION_COLUMNS.forEach((c, i) => {
        const md = cell(c).trim();
        if (md) options.push({ id: String.fromCharCode(97 + i), md });
      });
      const letters = [...new Set(answer.toLowerCase().replace(/[\s,，、|;；]/g, "").split(""))];
      if (!letters.length) return { error: "请在 answer 列填写正确选项字母，例如 B 或 AC", column: "answer" };
      if (letters.some((l) => !options.some((o) => o.id === l))) return { error: `正确选项“${answer}”对应的选项列为空`, column: "answer" };
      if (type === "single" && letters.length !== 1) return { error: "单选题只能有一个正确选项", column: "answer" };
      return { options, answerKey: type === "single" ? { correct: letters[0] } : { correct: letters } };
    }
    case "judge": {
      const v = answer.toLowerCase();
      if (JUDGE_TRUE.has(v)) return { options: null, answerKey: { correct: true } };
      if (JUDGE_FALSE.has(v)) return { options: null, answerKey: { correct: false } };
      return { error: "判断题的 answer 请填写“对”或“错”", column: "answer" };
    }
    case "blank": {
      const blanks = answer
        .split("||")
        .map((b) => b.split("|").map((s) => s.trim()).filter(Boolean))
        .filter((b) => b.length);
      if (!blanks.length) return { error: "填空题请在 answer 列填写答案，多个空用 || 分隔", column: "answer" };
      return { options: null, answerKey: { blanks, ordered: !FALSE.has(cell("blank_ordered").trim().toLowerCase()), caseSensitive: false } };
    }
    case "coding": {
      const lang = cell("language").trim().toLowerCase() || "javascript";
      const language = (CODING_LANGUAGES as readonly string[]).includes(lang) ? lang : "other";
      return { options: null, answerKey: { language, starter: cell("starter_code") } };
    }
    case "ordering": {
      const options: ChoiceOption[] = [];
      OPTION_COLUMNS.forEach((c, i) => {
        const md = cell(c).trim();
        if (md) options.push({ id: String.fromCharCode(97 + i), md });
      });
      if (options.length < 2) return { error: "排序题请按正确顺序在 option_a、option_b… 列填写至少两项", column: "option_a" };
      return { options, answerKey: { order: options.map((o) => o.id) } };
    }
    case "output": {
      const lang = cell("language").trim().toLowerCase() || "javascript";
      if (!(OUTPUT_LANGUAGES as readonly string[]).includes(lang)) return { error: "代码输出题的 language 只能是 javascript、typescript 或 python", column: "language" };
      return { options: null, answerKey: { language: lang, code: cell("starter_code"), expected: cell("answer") } };
    }
  }
}

/** The reverse, for export: cells for TYPE_COLUMNS. */
export function typeDataToCells(type: QuestionType, options: ChoiceOption[] | null, key: AnswerKey | null): Record<string, string> {
  const out: Record<string, string> = Object.fromEntries(TYPE_COLUMNS.map((c) => [c, ""]));
  out.type = type;
  if ((type === "single" || type === "multiple") && options) {
    // Options are written in stored order; the answer uses the letters of that order.
    options.slice(0, OPTION_COLUMNS.length).forEach((o, i) => (out[OPTION_COLUMNS[i]] = o.md));
    const letter = (id: string) => optionLetter(options.findIndex((o) => o.id === id));
    out.answer = type === "single" ? letter((key as { correct: string }).correct) : (key as { correct: string[] }).correct.map(letter).sort().join("");
  } else if (type === "judge" && key) out.answer = (key as { correct: boolean }).correct ? "对" : "错";
  else if (type === "blank" && key) {
    const k = key as BlankKey;
    out.answer = k.blanks.map((b) => b.join("|")).join("||");
    out.blank_ordered = k.ordered ? "" : "否";
  } else if (type === "coding" && key) {
    out.language = (key as CodingKey).language;
    out.starter_code = (key as CodingKey).starter;
  } else if (type === "ordering" && options && key) {
    // Written in the correct order.
    const pos = new Map((key as OrderingKey).order.map((id, i) => [id, i]));
    [...options].sort((a, b) => (pos.get(a.id) ?? 99) - (pos.get(b.id) ?? 99)).slice(0, OPTION_COLUMNS.length).forEach((o, i) => (out[OPTION_COLUMNS[i]] = o.md));
  } else if (type === "output" && key) {
    out.language = (key as OutputKey).language;
    out.starter_code = (key as OutputKey).code;
    out.answer = (key as OutputKey).expected;
  } else if (type === "design" && (key as DesignKey | null)?.board) out.answer = JSON.stringify((key as DesignKey).board);
  return out;
}
