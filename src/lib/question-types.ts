/**
 * Question types and automatic grading (pure; shared by server and browser).
 *
 *   essay     问答题  self-assessed (optionally with an AI score), answer_md is the reference answer
 *   single    单选题  options + one correct option
 *   multiple  多选题  options + one or more correct options (all-or-nothing for "correct", partial score)
 *   judge     判断题  true / false
 *   blank     填空题  one list of accepted answers per blank; optionally order-independent
 *   coding    编程题  judged on test cases (judge service or the browser), otherwise self-assessed
 *   ordering  排序题  options are the items in their correct order; arranged by the learner
 *   output    代码输出题 a snippet (JavaScript / TypeScript / Python) and what it really printed when
 *                     the author ran it; the learner predicts the output
 *   design    系统设计题 answered on a board (components and connections, src/lib/design-board.ts)
 *                     with a written explanation; self-assessed point by point against the key
 *                     points (optionally by AI). The key holds the reference board, if there is one
 *
 * Options and blank answers are Markdown/plain text; option ids are stable so the display order
 * can be shuffled per attempt without changing what is stored.
 */
import { z } from "zod";
import { codingSettings } from "./coding-task";
import { boardSchema, boardText, designText, isEmptyBoard, type Board } from "./design-board";
import { canonicalJson, functionLanguagesNote, supportsFunctionStyle } from "./coding-function";
import { caseProblem } from "./coding-signature";
import type { Rating } from "@/lib/review/scheduler";

export const QUESTION_TYPES = ["essay", "single", "multiple", "judge", "blank", "coding", "ordering", "output", "design"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const TYPE_LABEL: Record<QuestionType, string> = {
  essay: "问答题",
  single: "单选题",
  multiple: "多选题",
  judge: "判断题",
  blank: "填空题",
  coding: "编程题",
  ordering: "排序题",
  output: "代码输出题",
  design: "系统设计题",
};

/** Types graded automatically. */
export const OBJECTIVE_TYPES: readonly QuestionType[] = ["single", "multiple", "judge", "blank", "ordering", "output"];
export const isObjective = (t: QuestionType) => OBJECTIVE_TYPES.includes(t);
/** Answered in the learner's own words (or drawing), then compared with the key points by themselves. */
export const isWritten = (t: QuestionType) => t === "essay" || t === "design";

/** Languages a 代码输出题 snippet can be written in (the author runs it in the browser to get its output). */
export const OUTPUT_LANGUAGES = ["javascript", "typescript", "python"] as const;

export const CODING_LANGUAGES = ["javascript", "typescript", "python", "java", "go", "cpp", "c", "rust", "sql", "shell", "other"] as const;
export type CodingLanguage = (typeof CODING_LANGUAGES)[number];

export const MAX_OPTIONS = 10;
export const MAX_BLANKS = 20;

export const optionSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{1,8}$/),
  md: z.string().trim().min(1, "选项内容不能为空").max(4000, "单个选项最多 4000 字符"),
});
export type ChoiceOption = z.output<typeof optionSchema>;

export const answerKeySchemas = {
  // fixedOrder: always show the options as authored (never shuffled per attempt).
  single: z.object({ correct: z.string().min(1), fixedOrder: z.boolean().optional() }),
  multiple: z.object({ correct: z.array(z.string()).min(1, "至少选择一个正确选项"), fixedOrder: z.boolean().optional() }),
  judge: z.object({ correct: z.boolean() }),
  blank: z.object({
    blanks: z
      .array(z.array(z.string().trim().min(1).max(200)).min(1, "每个空至少一个答案").max(10))
      .min(1, "至少一个空")
      .max(MAX_BLANKS),
    ordered: z.boolean().default(true),
    caseSensitive: z.boolean().default(false),
  }),
  coding: z.object({ language: z.enum(CODING_LANGUAGES).default("javascript"), starter: z.string().max(20000).default(""), ...codingSettings }),
  // The option ids in their correct order (the options are stored in that order too).
  ordering: z.object({ order: z.array(z.string()).min(2, "至少两项").max(MAX_OPTIONS) }),
  output: z.object({
    language: z.enum(OUTPUT_LANGUAGES),
    code: z.string().trim().min(1, "请填写代码").max(20000, "代码最多 20000 字符"),
    expected: z.string().max(20000, "输出最多 20000 字符").refine((s) => !!s.trim(), "请运行代码得出输出，或手动填写"),
  }),
  // The reference board; what an answer is checked against are the question's key points.
  design: z.object({ board: boardSchema.nullable().default(null) }),
} as const;

export type AnswerKey =
  | z.output<(typeof answerKeySchemas)["design"]>
  | z.output<(typeof answerKeySchemas)["single"]>
  | z.output<(typeof answerKeySchemas)["multiple"]>
  | z.output<(typeof answerKeySchemas)["judge"]>
  | z.output<(typeof answerKeySchemas)["blank"]>
  | z.output<(typeof answerKeySchemas)["coding"]>
  | z.output<(typeof answerKeySchemas)["ordering"]>
  | z.output<(typeof answerKeySchemas)["output"]>;
export type OrderingKey = z.output<(typeof answerKeySchemas)["ordering"]>;
export type OutputKey = z.output<(typeof answerKeySchemas)["output"]>;
export type DesignKey = z.output<(typeof answerKeySchemas)["design"]>;
export type BlankKey = z.output<(typeof answerKeySchemas)["blank"]>;
export type CodingKey = z.output<(typeof answerKeySchemas)["coding"]>;

/** The first case of a function-style question that cannot be right ("2 的期望返回值…"), or null. */
export function functionCaseProblem(coding: Pick<CodingKey, "signature">, cases: { stdin: string; expected: string }[]): string | null {
  for (const [i, c] of cases.entries()) {
    if (c.expected.trim() && canonicalJson(c.expected) === null) return `${i + 1} 的期望返回值不是合法的 JSON（字符串要加双引号）`;
    const problem = coding.signature ? caseProblem(coding.signature, c) : null;
    if (problem) return `${i + 1}：${problem}`;
  }
  return null;
}

/**
 * Validates the type-specific part of a question. Returns field errors keyed like the form
 * ("options", "answerKey") or the normalized options/key.
 */
export function validateTypeData(
  type: QuestionType,
  options: unknown,
  answerKey: unknown,
): { ok: true; options: ChoiceOption[] | null; answerKey: AnswerKey | null } | { ok: false; errors: Record<string, string> } {
  if (type === "essay") return { ok: true, options: null, answerKey: null };
  if (type === "ordering") {
    const opts = z.array(optionSchema).min(2, "至少两项").max(MAX_OPTIONS, `最多 ${MAX_OPTIONS} 项`).safeParse(options);
    if (!opts.success) return { ok: false, errors: { options: opts.error.issues[0]?.message ?? "排序项无效" } };
    const ids = opts.data.map((o) => o.id);
    if (new Set(ids).size !== ids.length) return { ok: false, errors: { options: "排序项标识重复" } };
    // The correct order is the order the items are written in.
    return { ok: true, options: opts.data, answerKey: { order: ids } };
  }
  if (type === "single" || type === "multiple") {
    const opts = z.array(optionSchema).min(2, "至少两个选项").max(MAX_OPTIONS, `最多 ${MAX_OPTIONS} 个选项`).safeParse(options);
    if (!opts.success) return { ok: false, errors: { options: opts.error.issues[0]?.message ?? "选项无效" } };
    if (new Set(opts.data.map((o) => o.id)).size !== opts.data.length) return { ok: false, errors: { options: "选项标识重复" } };
    const key = answerKeySchemas[type].safeParse(answerKey);
    if (!key.success) return { ok: false, errors: { answerKey: type === "single" ? "请选择正确选项" : (key.error.issues[0]?.message ?? "请选择正确选项") } };
    const ids = new Set(opts.data.map((o) => o.id));
    const correct = type === "single" ? [(key.data as { correct: string }).correct] : (key.data as { correct: string[] }).correct;
    if (!correct.every((c) => ids.has(c))) return { ok: false, errors: { answerKey: "正确选项不在选项中" } };
    const normalized = type === "multiple" ? { correct: [...new Set(correct)] } : key.data;
    return { ok: true, options: opts.data, answerKey: normalized };
  }
  const key = answerKeySchemas[type].safeParse(type === "design" ? (answerKey ?? {}) : answerKey);
  if (!key.success) return { ok: false, errors: { answerKey: key.error.issues[0]?.message ?? "答案无效" } };
  if (type === "coding") {
    const coding = key.data as CodingKey;
    const style = coding.style ?? "stdio";
    if (style === "sql" && coding.language !== "sql") return { ok: false, errors: { answerKey: "SQL 查询题的默认语言必须是 SQL" } };
    if (style === "function" && !supportsFunctionStyle(coding.language, coding.signature)) return { ok: false, errors: { answerKey: `默认语言不能用：${functionLanguagesNote(coding.signature)}` } };
    if (style !== "stdio" && coding.comparison === "checker") return { ok: false, errors: { answerKey: "函数模式和 SQL 查询题不使用自定义判题程序" } };
    if (style === "function") {
      const problem = functionCaseProblem(coding, coding.samples ?? []);
      if (problem) return { ok: false, errors: { answerKey: `样例 ${problem}` } };
    }
    if (coding.comparison === "checker" && !coding.checker?.code.trim()) return { ok: false, errors: { answerKey: "选择了自定义判题程序，请填写判题程序代码" } };
    // What belongs to another way of answering is not kept.
    return {
      ok: true,
      options: null,
      answerKey: {
        ...coding,
        ...(coding.checker && coding.comparison !== "checker" ? { checker: undefined } : {}),
        ...(coding.signature && style !== "function" ? { signature: undefined } : {}),
        ...(coding.sqlDialect && (style !== "sql" || coding.sqlDialect === "sqlite") ? { sqlDialect: undefined } : {}),
      },
    };
  }
  if (type === "design") {
    const { board } = key.data as DesignKey;
    return { ok: true, options: null, answerKey: { board: isEmptyBoard(board) ? null : board } };
  }
  return { ok: true, options: null, answerKey: key.data };
}

// ---------------------------------------------------------------------------
// Responses and grading
// ---------------------------------------------------------------------------

export type Response =
  | { kind: "single"; choice: string | null }
  | { kind: "multiple"; choices: string[] }
  | { kind: "judge"; value: boolean | null }
  | { kind: "blank"; blanks: string[] }
  | { kind: "text"; text: string }
  | { kind: "code"; code: string; language?: string }
  | { kind: "order"; order: string[] }
  | { kind: "design"; board: Board; text: string };
export type DesignResponse = Extract<Response, { kind: "design" }>;

export const responseSchema: z.ZodType<Response> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("single"), choice: z.string().max(16).nullable() }),
  z.object({ kind: z.literal("multiple"), choices: z.array(z.string().max(16)).max(MAX_OPTIONS) }),
  z.object({ kind: z.literal("judge"), value: z.boolean().nullable() }),
  z.object({ kind: z.literal("blank"), blanks: z.array(z.string().max(500)).max(MAX_BLANKS) }),
  z.object({ kind: z.literal("text"), text: z.string().max(20000) }),
  z.object({ kind: z.literal("code"), code: z.string().max(100000), language: z.string().max(20).optional() }),
  z.object({ kind: z.literal("order"), order: z.array(z.string().max(16)).max(MAX_OPTIONS) }),
  z.object({ kind: z.literal("design"), board: boardSchema, text: z.string().max(20000) }),
]);

export type Grade = { correct: boolean | null; score: number | null };

/** Whether a response counts as answered (for "unanswered" warnings in exams). */
export function isAnswered(r: Response | null | undefined): boolean {
  if (!r) return false;
  switch (r.kind) {
    case "single":
      return r.choice !== null;
    case "multiple":
      return r.choices.length > 0;
    case "judge":
      return r.value !== null;
    case "blank":
      return r.blanks.some((b) => b.trim());
    case "text":
      return !!r.text.trim();
    case "code":
      return !!r.code.trim();
    case "order":
      return r.order.length > 0;
    case "design":
      return !isEmptyBoard(r.board) || !!r.text.trim();
  }
}

/** An open answer in words (written, code, or a design with its board), for comparing with the key points and for AI scoring. */
export function openAnswerText(r: Response | null | undefined): string {
  if (r?.kind === "text") return r.text;
  if (r?.kind === "code") return r.code.trim() ? "```" + (r.language ?? "") + "\n" + r.code + "\n```" : "";
  return r?.kind === "design" ? designText(r) : "";
}

/** Lenient comparison for blanks: trimmed, full-width folded, inner whitespace collapsed. */
export function normalizeBlank(s: string, caseSensitive = false) {
  const folded = s
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[。.；;，,]+$/, "");
  return caseSensitive ? folded : folded.toLowerCase();
}

/** Largest number of answers that can be assigned to distinct blanks (bipartite matching). */
function maxMatching(adj: boolean[][]): number {
  const n = adj.length;
  const m = adj[0]?.length ?? 0;
  const matchOfSlot = new Array<number>(m).fill(-1);
  const tryAssign = (i: number, seen: boolean[]): boolean => {
    for (let j = 0; j < m; j++) {
      if (!adj[i][j] || seen[j]) continue;
      seen[j] = true;
      if (matchOfSlot[j] === -1 || tryAssign(matchOfSlot[j], seen)) {
        matchOfSlot[j] = i;
        return true;
      }
    }
    return false;
  };
  let count = 0;
  for (let i = 0; i < n; i++) if (tryAssign(i, new Array(m).fill(false))) count++;
  return count;
}

export function gradeResponse(type: QuestionType, key: AnswerKey | null, r: Response | null | undefined): Grade {
  if (!isObjective(type) || !key) return { correct: null, score: null };
  if (!r || !isAnswered(r)) return { correct: false, score: 0 };
  switch (type) {
    case "single": {
      const ok = r.kind === "single" && r.choice === (key as { correct: string }).correct;
      return { correct: ok, score: ok ? 1 : 0 };
    }
    case "multiple": {
      if (r.kind !== "multiple") return { correct: false, score: 0 };
      const correct = new Set((key as { correct: string[] }).correct);
      const chosen = new Set(r.choices);
      const wrongPick = [...chosen].some((c) => !correct.has(c));
      const hits = [...chosen].filter((c) => correct.has(c)).length;
      const exact = !wrongPick && hits === correct.size;
      // Partial credit only when nothing wrong was chosen (the usual exam convention).
      return { correct: exact, score: exact ? 1 : wrongPick ? 0 : hits / correct.size };
    }
    case "judge": {
      const ok = r.kind === "judge" && r.value === (key as { correct: boolean }).correct;
      return { correct: ok, score: ok ? 1 : 0 };
    }
    case "blank": {
      if (r.kind !== "blank") return { correct: false, score: 0 };
      const k = key as BlankKey;
      const norm = (s: string) => normalizeBlank(s, k.caseSensitive);
      const accepted = k.blanks.map((variants) => new Set(variants.map(norm)));
      const answers = k.blanks.map((_, i) => norm(r.blanks[i] ?? ""));
      let hits: number;
      if (k.ordered) hits = answers.filter((a, i) => a && accepted[i].has(a)).length;
      else hits = maxMatching(answers.map((a) => accepted.map((set) => !!a && set.has(a))));
      const total = k.blanks.length;
      return { correct: hits === total, score: hits / total };
    }
    case "ordering": {
      if (r.kind !== "order") return { correct: false, score: 0 };
      const order = (key as OrderingKey).order;
      const exact = order.length === r.order.length && order.every((id, i) => r.order[i] === id);
      return { correct: exact, score: exact ? 1 : orderedShare(order, r.order) };
    }
    case "output": {
      if (r.kind !== "text") return { correct: false, score: 0 };
      return gradeOutput((key as OutputKey).expected, r.text);
    }
  }
  return { correct: null, score: null };
}

/**
 * Partial credit of an arrangement: the longest run of items already in the right relative order
 * (a longest increasing subsequence of their correct positions), as a share of all items, so
 * moving one item out of place costs one item, not every item after it.
 */
export function orderedShare(correct: string[], given: string[]): number {
  const pos = new Map(correct.map((id, i) => [id, i]));
  const seq = given.map((id) => pos.get(id)).filter((p): p is number => p !== undefined);
  const tails: number[] = [];
  for (const p of seq) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < p) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = p;
  }
  return correct.length ? tails.length / correct.length : 0;
}

/** Lines of an output as compared: line endings unified, trailing spaces and blank lines at the end ignored. */
export const outputLines = (s: string) => {
  const lines = s.replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines;
};

/** A predicted output against the real one: right when every line matches; partial credit per line. */
export function gradeOutput(expected: string, given: string): Grade {
  const e = outputLines(expected), g = outputLines(given);
  const same = e.filter((l, i) => g[i] === l).length;
  const correct = e.length === g.length && same === e.length;
  return { correct, score: correct ? 1 : same / Math.max(e.length, g.length, 1) };
}

/** Suggested self-rating from an automatic grade (the user still decides). */
export function suggestedRating(g: Grade): Rating | null {
  if (g.score === null) return null;
  if (g.correct) return "good";
  return g.score >= 0.5 ? "hard" : "again";
}

/** How a self-rating counts toward accuracy for questions that are not graded automatically. */
export const RATING_SCORE: Record<Rating, number> = { again: 0, hard: 0.5, good: 1 };

/** Options that refer to the others ("以上都对", "all of the above", "A 和 B") only make sense in their authored order. */
const ORDER_DEPENDENT = /以上|上述|前面|前述|都(不)?(对|正确|错)|均(不)?(对|正确|错)|全(都|部)(对|正确|错|不)|[A-J]\s*[和与及、,，]\s*[A-J]|all of the above|none of the above|both [a-j] and [a-j]/i;

/** Whether choice options keep their authored order instead of being shuffled per attempt. */
export function keepsOptionOrder(options: ChoiceOption[] | null, key: AnswerKey | null): boolean {
  // 排序题: the authored order is the answer, so it is always shuffled.
  if (key && "order" in key) return false;
  if ((key as { fixedOrder?: boolean } | null)?.fixedOrder) return true;
  return !!options?.some((o) => ORDER_DEPENDENT.test(o.md));
}

/** Deterministic shuffle (Fisher–Yates with a seeded PRNG) so a session keeps one option order. */
export function shuffled<T>(items: readonly T[], seed: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const optionLetter = (index: number) => String.fromCharCode(65 + index);

/** Whether the explanation is only the reference board in words, which a page that shows the board leaves out. */
export function repeatsBoard(q: { type: QuestionType; answerKey: AnswerKey | null; answerMd: string }): boolean {
  return q.type === "design" && (!q.answerMd.trim() || q.answerMd === defaultExplanation("design", null, q.answerKey));
}

/** The explanation stored for objective questions when the author leaves it empty. */
export function defaultExplanation(type: QuestionType, options: ChoiceOption[] | null, key: AnswerKey | null): string {
  if (!key) return "";
  const letter = (id: string) => {
    const i = options?.findIndex((o) => o.id === id) ?? -1;
    return i >= 0 ? optionLetter(i) : id;
  };
  switch (type) {
    case "single":
      return `正确答案：${letter((key as { correct: string }).correct)}`;
    case "multiple":
      return `正确答案：${(key as { correct: string[] }).correct.map(letter).sort().join("、")}`;
    case "judge":
      return `正确答案：${(key as { correct: boolean }).correct ? "正确" : "错误"}`;
    case "blank":
      return `参考答案：${(key as BlankKey).blanks.map((b, i) => `（${i + 1}）${b.join(" / ")}`).join("；")}`;
    case "coding":
      return "（未提供参考实现）";
    case "ordering": {
      const text = (id: string) => options?.find((o) => o.id === id)?.md ?? id;
      return `正确顺序：\n\n${(key as OrderingKey).order.map((id, i) => `${i + 1}. ${text(id)}`).join("\n")}`;
    }
    case "design": {
      const { board } = key as DesignKey;
      return board ? `参考架构图：\n\n${boardText(board)}` : "对照核心要点逐条检查。";
    }
    case "output":
      return "运行结果：\n\n```text\n" + (key as OutputKey).expected.replace(/\n$/, "") + "\n```";
    default:
      return "";
  }
}

/** Device hint for coding questions: touch-first small screens are poor for writing code. */
export function prefersNoCoding(): boolean {
  if (typeof window === "undefined") return false;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const small = window.matchMedia?.("(max-width: 768px)").matches;
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent);
  return !!((coarse && small) || mobileUa);
}
