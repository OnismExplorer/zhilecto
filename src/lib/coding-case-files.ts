/**
 * Test data files for coding questions (pure; runs in the browser): pairs of input / expected
 * output files as online judges use them (1.in + 1.out or 1.ans, input1.txt + output1.txt),
 * loose or in a ZIP. Exported test data uses the same layout, so it imports back unchanged.
 */
import { strToU8, unzipSync, zipSync } from "fflate";
import { CODING_LIMITS, type CodingCase } from "./coding-task";
import { BROWSER_LANGUAGES, LANGUAGE_TEMPLATE } from "./coding-languages";
import type { CodingLanguage } from "./question-types";

/** `bytes` is null for a file too large to be a test case (it is reported, not read). */
export type CaseFile = { path: string; bytes: Uint8Array | null };
/** `expected` is null when the input has no output file (it can be generated afterwards). */
export type ImportedCase = { name: string; stdin: string; expected: string | null; error?: string };
export type CaseImport = { cases: ImportedCase[]; skipped: { name: string; reason: string }[]; fatal?: string };

export const CASE_FILE_ACCEPT = ".zip,.in,.out,.ans,.txt,.input,.output,.answer";
const ZIP_MAX_BYTES = 20 * 1024 * 1024;
const UNZIPPED_MAX_BYTES = 40 * 1024 * 1024;
const IN_EXT = /\.(in|input)$/i;
const OUT_EXT = /\.(out|ans|output|answer)$/i;
const IN_WORD = "(?:input|in)";
const OUT_WORD = "(?:output|out|answer|ans)";
// input1.txt, in_1.txt, 1-in.txt, sample.input.txt … ("index.txt" is not an input file).
const TXT_PATTERNS: [RegExp, "in" | "out"][] = [
  [new RegExp(`^${IN_WORD}(?:[-_.]?(?=\\d)|[-_.])(.+)$|^${IN_WORD}$`, "i"), "in"],
  [new RegExp(`^${OUT_WORD}(?:[-_.]?(?=\\d)|[-_.])(.+)$|^${OUT_WORD}$`, "i"), "out"],
  [new RegExp(`^(.+?)[-_.]${IN_WORD}$`, "i"), "in"],
  [new RegExp(`^(.+?)[-_.]${OUT_WORD}$`, "i"), "out"],
];

export const formatBytes = (n: number) => (n < 1000 ? `${n} B` : n < 999_500 ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} KB` : `${Number((n / 1_000_000).toFixed(1))} MB`);

export const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** A case of at most 65536 characters is at most 4 bytes per character in UTF-8. */
const MAX_FILE_BYTES = CODING_LIMITS.caseChars * 4;

const ignored = (path: string) => path.endsWith("/") || /(^|\/)(__MACOSX|\.[^/]*)(\/|$)/.test(path);

/** Which case a file belongs to and whether it is the input or the expected output. */
export function caseFileRole(path: string): { key: string; role: "in" | "out" } | null {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1), base = path.slice(slash + 1);
  if (IN_EXT.test(base)) return { key: dir + base.replace(IN_EXT, ""), role: "in" };
  if (OUT_EXT.test(base)) return { key: dir + base.replace(OUT_EXT, ""), role: "out" };
  if (!/\.txt$/i.test(base)) return null;
  const stem = base.slice(0, -4);
  for (const [pattern, role] of TXT_PATTERNS) {
    const m = pattern.exec(stem);
    if (m) return { key: dir + (m[1] ?? ""), role };
  }
  return null;
}

function decode(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "").replace(/\r\n/g, "\n");
  } catch {
    return null;
  }
}

/** Pairs input and output files into cases, in natural order (2 before 10). */
export function parseCaseFiles(files: CaseFile[]): CaseImport {
  const groups = new Map<string, { in?: CaseFile; out?: CaseFile }>();
  const skipped: CaseImport["skipped"] = [];
  for (const f of files) {
    const role = caseFileRole(f.path);
    if (!role) {
      skipped.push({ name: f.path, reason: "不是测试数据文件" });
      continue;
    }
    const g = groups.get(role.key) ?? {};
    if (g[role.role]) {
      skipped.push({ name: f.path, reason: `与 ${g[role.role]!.path} 重复` });
      continue;
    }
    g[role.role] = f;
    groups.set(role.key, g);
  }
  const cases: ImportedCase[] = [];
  for (const key of [...groups.keys()].sort(naturalCompare)) {
    const g = groups.get(key)!;
    if (!g.in) {
      skipped.push({ name: g.out!.path, reason: "没有对应的输入文件" });
      continue;
    }
    const name = g.in.path.replace(IN_EXT, "").replace(/\.txt$/i, "");
    const tooLarge = !g.in.bytes || (g.out && !g.out.bytes);
    const stdin = g.in.bytes && decode(g.in.bytes);
    const expected = g.out?.bytes ? decode(g.out.bytes) : null;
    const error =
      tooLarge || (stdin ?? "").length > CODING_LIMITS.caseChars || (expected?.length ?? 0) > CODING_LIMITS.caseChars
        ? `超过 ${CODING_LIMITS.caseChars} 字符`
        : stdin === null || (g.out && expected === null)
          ? "不是 UTF-8 文本"
          : undefined;
    cases.push({ name, stdin: stdin ?? "", expected: error ? null : expected, ...(error ? { error } : {}) });
  }
  if (!cases.length) return { cases, skipped, fatal: "没有找到测试数据：需要 1.in 与 1.out（或 .ans）这样成对的文件。" };
  return { cases, skipped };
}

/** Unpacks the test data files of a ZIP (bounded); folders and OS metadata are skipped. */
export function unzipCaseFiles(zip: Uint8Array): { files: CaseFile[]; fatal?: string } {
  if (zip.byteLength > ZIP_MAX_BYTES) return { files: [], fatal: "压缩包超过 20 MB。" };
  let total = 0;
  const oversized: CaseFile[] = [];
  try {
    const entries = unzipSync(zip, {
      filter: (f) => {
        if (ignored(f.name) || !caseFileRole(f.name)) return false;
        if (f.originalSize > MAX_FILE_BYTES) {
          oversized.push({ path: f.name.replace(/^\.\//, ""), bytes: null });
          return false;
        }
        total += f.originalSize;
        if (total > UNZIPPED_MAX_BYTES) throw new RangeError("too large");
        return true;
      },
    });
    return { files: [...Object.entries(entries).map(([path, bytes]) => ({ path: path.replace(/^\.\//, ""), bytes })), ...oversized] };
  } catch (err) {
    return { files: [], fatal: err instanceof RangeError ? "压缩包解压后超过 40 MB。" : "不是有效的 ZIP 压缩包。" };
  }
}

/** Reads picked or dropped files: ZIPs are unpacked, other files are used as they are. */
export async function readCaseFiles(list: File[]): Promise<CaseImport> {
  const files: CaseFile[] = [];
  for (const file of list) {
    if (/\.zip$/i.test(file.name)) {
      const unzipped = file.size > ZIP_MAX_BYTES ? { files: [], fatal: "压缩包超过 20 MB。" } : unzipCaseFiles(new Uint8Array(await file.arrayBuffer()));
      if (unzipped.fatal) return { cases: [], skipped: [], fatal: `${file.name}：${unzipped.fatal}` };
      files.push(...unzipped.files);
    } else {
      files.push({ path: file.name, bytes: file.size > MAX_FILE_BYTES ? null : new Uint8Array(await file.arrayBuffer()) });
    }
  }
  return parseCaseFiles(files);
}

/** Test data as a ZIP of 1.in / 1.out … in the given order. */
export function casesZip(cases: CodingCase[]): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  cases.forEach((c, i) => {
    entries[`${i + 1}.in`] = strToU8(c.stdin);
    entries[`${i + 1}.out`] = strToU8(c.expected);
  });
  return zipSync(entries, { level: 6 });
}

const FENCE_LANGUAGE: Record<string, CodingLanguage> = {
  js: "javascript", javascript: "javascript", node: "javascript", mjs: "javascript",
  ts: "typescript", typescript: "typescript",
  py: "python", python: "python", python3: "python", py3: "python",
  java: "java", go: "go", golang: "go",
  cpp: "cpp", "c++": "cpp", cc: "cpp", cxx: "cpp", c: "c",
  rust: "rust", rs: "rust", sh: "shell", bash: "shell", shell: "shell", sql: "sql", sqlite: "sql",
};

/** The first code block of the reference answer written in one of `languages`, if any. */
export function answerCode(answerMd: string, languages: readonly CodingLanguage[]): { language: CodingLanguage; code: string } | null {
  for (const m of answerMd.matchAll(/^ {0,3}(`{3,}|~{3,})[ \t]*([\w+-]*)[^\n]*\n([\s\S]*?)\n {0,3}\1[ \t]*$/gm)) {
    const lang = FENCE_LANGUAGE[m[2].toLowerCase()];
    if (lang && languages.includes(lang) && m[3].trim()) return { language: lang, code: m[3] };
  }
  return null;
}

/**
 * Code to generate expected outputs with: the reference answer's first code block in a language
 * that can run (`languages`: the browser's, plus the judge service's when it is set up), otherwise
 * the reading template of the question's language, or of the first language that runs.
 */
export function referenceCode(answerMd: string, language: CodingLanguage, languages: readonly CodingLanguage[] = BROWSER_LANGUAGES, template: (l: CodingLanguage) => string = (l) => LANGUAGE_TEMPLATE[l]): { language: CodingLanguage; code: string } {
  const found = answerCode(answerMd, languages);
  if (found) return found;
  const fallback = languages.includes(language) ? language : languages.includes("python") ? "python" : (languages[0] ?? language);
  return { language: fallback, code: template(fallback) };
}
