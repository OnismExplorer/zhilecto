import Papa from "papaparse";
import { z } from "zod";
import { LIMITS } from "@/lib/validation/limits";
import { questionInput, normalizeNewlines } from "@/lib/validation/schemas";
import type { AnswerKey, ChoiceOption, QuestionType } from "@/lib/question-types";
import { readXlsx, XlsxError, type XlsxSheet } from "./xlsx";
import { TYPE_COLUMNS, typeDataFromCells, typeFromCell } from "./type-cells";

/** CSV template columns (GOAL §7.1). prompt and answer_md are required. */
export const CSV_COLUMNS = [
  "external_id",
  "prompt",
  "key_points_md",
  "answer_md",
  "topic",
  "tags",
  "difficulty",
  "source_url",
  "source_note",
  ...TYPE_COLUMNS,
] as const;
/** answer_md may be empty for objective types (an explanation is generated from the key). */
export const CSV_REQUIRED = ["prompt"] as const;

const COLUMN_FOR_FIELD: Record<string, string> = {
  externalId: "external_id",
  prompt: "prompt",
  keyPointsMd: "key_points_md",
  answerMd: "answer_md",
  topic: "topic",
  tags: "tags",
  difficulty: "difficulty",
  sourceUrl: "source_url",
  sourceNote: "source_note",
  options: "option_a",
  answerKey: "answer",
  type: "type",
};

export type CsvQuestionRow = {
  line: number;
  type: QuestionType;
  options: ChoiceOption[] | null;
  answerKey: AnswerKey | null;
  externalId: string | null;
  prompt: string;
  keyPointsMd: string;
  answerMd: string;
  topic: string;
  tags: string[];
  difficulty: "easy" | "medium" | "hard";
  sourceUrl: string | null;
  sourceNote: string | null;
  knowledgeTitles?: string[];
};

export type CsvIssue = { line: number; column?: string; message: string };

export type CsvParseResult = {
  rows: CsvQuestionRow[];
  errors: CsvIssue[];
  warnings: string[];
  fatal?: string;
};

/** Normalized prompt used for suspected-duplicate matching: trimmed, unified newlines. */
export function normalizePrompt(prompt: string) {
  return normalizeNewlines(prompt).trim();
}

/** Reverses the spreadsheet-formula escaping applied by our CSV export. */
export function unescapeCell(value: string) {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

/** Prefixes cells that a spreadsheet could interpret as a formula (OWASP CSV injection). */
export function escapeCell(value: string) {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function parseQuestionCsv(input: string): CsvParseResult {
  const warnings: string[] = [];
  if (new TextEncoder().encode(input).length > LIMITS.csvMaxBytes) {
    return { rows: [], errors: [], warnings, fatal: "文件超过 5 MB，请拆分后分批导入。" };
  }
  const text = input.replace(/^﻿/, "");
  if (!text.trim()) return { rows: [], errors: [], warnings, fatal: "文件是空的。" };

  // Track the physical line on which each record starts (records may span lines).
  const records: { data: Record<string, string>; line: number }[] = [];
  const parseErrors: CsvIssue[] = [];
  let lastCursor = 0;
  let lineAtCursor = 1;
  let headerLines = 0;
  let headers: string[] = [];

  const countNewlines = (from: number, to: number) => {
    let n = 0;
    for (let i = from; i < to; i++) if (text.charCodeAt(i) === 10) n++;
    return n;
  };

  Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
    step: (res) => {
      if (!headers.length) {
        headers = res.meta.fields ?? [];
        const firstNewline = text.indexOf("\n");
        headerLines = 1;
        lastCursor = firstNewline === -1 ? text.length : firstNewline + 1;
        lineAtCursor = 1 + headerLines;
      }
      // Skip blank lines between records when computing the start line.
      let start = lastCursor;
      while (start < text.length && (text[start] === "\n" || text[start] === "\r")) {
        if (text[start] === "\n") lineAtCursor++;
        start++;
      }
      const line = lineAtCursor;
      const cursor = res.meta.cursor;
      lineAtCursor += countNewlines(start, cursor);
      lastCursor = cursor;
      for (const e of res.errors) {
        if (e.code === "TooFewFields" || e.code === "TooManyFields") {
          parseErrors.push({ line, message: `列数与表头不一致（${e.code === "TooFewFields" ? "少" : "多"}了字段），请检查逗号与引号。` });
        } else {
          parseErrors.push({ line, message: `CSV 格式错误：${e.message}` });
        }
      }
      records.push({ data: res.data, line });
    },
  });

  return validateQuestionRecords(headers, records, parseErrors, warnings);
}

/**
 * Validates spreadsheet-like records (CSV or Excel) against the template: required columns,
 * row limit, field rules, duplicates inside the file. `line` is what errors refer to.
 */
export function validateQuestionRecords(
  headers: string[],
  records: { data: Record<string, string>; line: number }[],
  parseErrors: CsvIssue[] = [],
  warnings: string[] = [],
  maxRows: number = LIMITS.csvMaxRows,
): CsvParseResult {
  const missing = CSV_REQUIRED.filter((c) => !headers.includes(c));
  if (missing.length) {
    return { rows: [], errors: [], warnings, fatal: `缺少必填列：${missing.join("、")}。第一行必须是表头，可下载模板对照。` };
  }
  const unknown = headers.filter((h) => h && h !== "knowledge_titles" && !(CSV_COLUMNS as readonly string[]).includes(h));
  if (unknown.length) warnings.push(`以下列不在模板中，将被忽略：${unknown.join("、")}`);
  if (records.length === 0) return { rows: [], errors: [], warnings, fatal: "文件中没有数据行。" };
  if (records.length > maxRows) {
    return { rows: [], errors: [], warnings, fatal: `单次最多导入 ${maxRows} 行，当前 ${records.length} 行，请拆分文件。` };
  }

  const errors: CsvIssue[] = [...parseErrors];
  const rows: CsvQuestionRow[] = [];
  const seenExternal = new Map<string, number>();
  const seenPrompt = new Map<string, number>();

  for (const { data, line } of records) {
    const cell = (c: string) => unescapeCell(String(data[c] ?? ""));
    const knowledgeTitles = [...new Set(cell("knowledge_titles").split("|").map((t) => t.trim()).filter(Boolean))];
    if (knowledgeTitles.length > LIMITS.linksPerItem || knowledgeTitles.some((t) => t.length > LIMITS.titleMax)) {
      errors.push({ line, column: "knowledge_titles", message: `最多关联 ${LIMITS.linksPerItem} 个知识点，每个标题不超过 ${LIMITS.titleMax} 字符` });
      continue;
    }
    const difficultyRaw = cell("difficulty").trim().toLowerCase();
    const type = typeFromCell(cell("type"));
    if (!type) {
      errors.push({ line, column: "type", message: `题型“${cell("type")}”无效，可填 essay/single/multiple/judge/blank/coding 或 问答/单选/多选/判断/填空/编程` });
      continue;
    }
    const typeData = typeDataFromCells(type, cell);
    if ("error" in typeData) {
      errors.push({ line, column: typeData.column, message: typeData.error });
      continue;
    }
    const parsed = questionInput.safeParse({
      type,
      options: typeData.options,
      answerKey: typeData.answerKey,
      externalId: cell("external_id"),
      prompt: cell("prompt"),
      keyPointsMd: cell("key_points_md"),
      answerMd: cell("answer_md"),
      topic: cell("topic"),
      tags: cell("tags")
        .split("|")
        .map((t) => t.trim())
        .filter(Boolean),
      difficulty: difficultyRaw || "medium",
      sourceUrl: cell("source_url"),
      sourceNote: cell("source_note"),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        const column = COLUMN_FOR_FIELD[field] ?? field;
        const message =
          field === "difficulty" ? `难度“${difficultyRaw}”无效，只能是 easy / medium / hard` : issue.message;
        errors.push({ line, column, message });
      }
      continue;
    }
    const d = parsed.data;
    if (d.externalId) {
      const prev = seenExternal.get(d.externalId);
      if (prev) {
        errors.push({ line, column: "external_id", message: `external_id “${d.externalId}” 与第 ${prev} 行重复` });
        continue;
      }
      seenExternal.set(d.externalId, line);
    }
    const norm = normalizePrompt(d.prompt);
    const prevPrompt = seenPrompt.get(norm);
    if (prevPrompt) {
      errors.push({ line, column: "prompt", message: `题干与第 ${prevPrompt} 行完全相同` });
      continue;
    }
    seenPrompt.set(norm, line);
    rows.push({
      line,
      type: d.type,
      options: d.options,
      answerKey: d.answerKey,
      externalId: d.externalId,
      prompt: d.prompt,
      keyPointsMd: d.keyPointsMd,
      answerMd: d.answerMd,
      topic: d.topic,
      tags: d.tags,
      difficulty: d.difficulty,
      sourceUrl: d.sourceUrl,
      sourceNote: d.sourceNote,
      ...(knowledgeTitles.length ? { knowledgeTitles } : {}),
    });
  }
  errors.sort((a, b) => a.line - b.line);
  return { rows, errors, warnings };
}

export type DuplicateDecision = "skip" | "overwrite" | "keep_both";
export const duplicateDecision = z.enum(["skip", "overwrite", "keep_both"]);

/** Serializes rows to CSV with formula escaping. */
export function toCsv(header: readonly string[], rows: (string | null | undefined)[][]): string {
  const data = rows.map((r) => r.map((v) => escapeCell(v ?? "")));
  return "﻿" + Papa.unparse({ fields: [...header], data }, { quotes: true, newline: "\r\n" });
}

/** Excel workbooks use the same template: first sheet, first row is the header. */
export function parseQuestionXlsx(bytes: Uint8Array): CsvParseResult {
  if (bytes.byteLength > LIMITS.xlsxMaxBytes) return { rows: [], errors: [], warnings: [], fatal: "文件超过 10 MB，请拆分后分批导入。" };
  let sheet: XlsxSheet;
  try {
    sheet = readXlsx(bytes);
  } catch (err) {
    return { rows: [], errors: [], warnings: [], fatal: err instanceof XlsxError ? err.message : "无法读取 Excel 文件。" };
  }
  const [head, ...body] = sheet.rows;
  if (!head) return { rows: [], errors: [], warnings: [], fatal: "工作表是空的。" };
  const headers = head.cells.map((h) => h.trim().toLowerCase());
  const records = body
    .filter((r) => r.cells.some((c) => c.trim()))
    .map((r) => ({ line: r.number, data: Object.fromEntries(headers.map((h, i) => [h, r.cells[i] ?? ""])) }));
  const warnings = sheet.name ? [`读取的是第一个工作表「${sheet.name}」。`] : [];
  return validateQuestionRecords(headers, records, [], warnings);
}
