/**
 * Minimal, dependency-free Office Open XML spreadsheet support (SpreadsheetML in a ZIP):
 *   - readXlsx: the first worksheet as rows of strings (shared, inline and formula-result strings,
 *     numbers, booleans), with the sheet's own row numbers for error messages;
 *   - writeXlsx: one sheet of text cells (used for the template and the question export).
 * Formulas are never evaluated; only cached values are read. Archive size is bounded.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { LIMITS } from "@/lib/validation/limits";

const MAX_UNCOMPRESSED = 100 * 1024 * 1024;
const MAX_COLUMNS = 64;
const MAX_CELLS = (LIMITS.csvMaxRows + 1) * MAX_COLUMNS;

export class XlsxError extends Error {}

function decodeXml(s: string): string {
  return s
    .replace(/&(lt|gt|amp|quot|apos|#x[0-9a-f]+|#\d+);/gi, (_, e: string) => {
      const map: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
      if (map[e.toLowerCase()]) return map[e.toLowerCase()];
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) throw new XlsxError("工作簿包含无效的 XML 字符。");
      return String.fromCodePoint(code);
    })
    // OOXML escapes control characters as _xHHHH_ (e.g. _x000D_ for CR).
    .replace(/_x([0-9a-f]{4})_/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/** Text of a <si> / <is> element: all <t> runs, excluding phonetic (<rPh>) runs. */
function richText(xml: string): string {
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  return [...withoutPhonetic.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => decodeXml(m[1] ?? "")).join("");
}

function columnIndex(ref: string): number {
  if (!/^[A-Z]{1,3}[1-9][0-9]{0,6}$/i.test(ref)) throw new XlsxError("单元格坐标无效。");
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

export type XlsxSheet = { name: string; rows: { number: number; cells: string[] }[] };

export function readXlsx(bytes: Uint8Array): XlsxSheet {
  let files: Record<string, Uint8Array>;
  let total = 0;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_UNCOMPRESSED) throw new XlsxError("工作簿解压后过大。");
        return f.name.startsWith("xl/") && (f.name.endsWith(".xml") || f.name.endsWith(".rels"));
      },
    });
  } catch (err) {
    if (err instanceof XlsxError) throw err;
    throw new XlsxError("不是有效的 Excel（.xlsx）文件。旧版 .xls 请先另存为 .xlsx 或 CSV。");
  }
  const text = (name: string) => (files[name] ? strFromU8(files[name]) : null);
  const workbook = text("xl/workbook.xml");
  if (!workbook) throw new XlsxError("不是有效的 Excel（.xlsx）文件。");

  // First sheet in workbook order → its part via the workbook relationships.
  const firstSheet = /<sheet\b[^>]*>/.exec(workbook)?.[0];
  if (!firstSheet) throw new XlsxError("工作簿中没有工作表。");
  const sheetName = decodeXml(attr(firstSheet, "name") ?? "Sheet1");
  const relId = attr(firstSheet, "r:id");
  const rels = text("xl/_rels/workbook.xml.rels") ?? "";
  let target = "worksheets/sheet1.xml";
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    if (attr(m[0], "Id") === relId) target = attr(m[0], "Target") ?? target;
  }
  const sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  const sheet = text(sheetPath);
  if (!sheet) throw new XlsxError("无法读取第一个工作表。");

  const shared = [...(text("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => richText(m[1] ?? ""));

  const rows: XlsxSheet["rows"] = [];
  let cellCount = 0;
  let implicitRow = 0;
  for (const rm of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
    if (rows.length >= LIMITS.csvMaxRows + 1) throw new XlsxError(`一次最多导入 ${LIMITS.csvMaxRows} 行题目。`);
    const number = Number(attr(` ${rm[1] ?? rm[3] ?? ""}`, "r")) || implicitRow + 1;
    implicitRow = number;
    const cells: string[] = [];
    let implicitCol = -1;
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = ` ${cm[1]}`;
      const ref = attr(tag, "r");
      const col = ref ? columnIndex(ref) : implicitCol + 1;
      // 在展开稀疏数组前检查，防止极短的异常坐标触发巨量分配。
      if (col >= MAX_COLUMNS || ++cellCount > MAX_CELLS) throw new XlsxError(`工作表最多 ${MAX_COLUMNS} 列，或单元格数量超限。`);
      implicitCol = col;
      const type = attr(tag, "t") ?? "n";
      const inner = cm[2] ?? "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let value = "";
      if (type === "s") value = shared[Number(v)] ?? "";
      else if (type === "inlineStr") value = richText(/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? "");
      else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
      else if (type === "e") value = "";
      else value = v !== undefined ? decodeXml(v) : "";
      cells[col] = value;
    }
    rows.push({ number, cells: Array.from(cells, (c) => c ?? "") });
  }
  return { name: sheetName, rows };
}

const escapeXml = (s: string) =>
  s
    .replace(/\r\n?/g, "\n")
    // A literal "_x0041_" would be decoded by spreadsheet apps; escape its underscore.
    .replace(/_x([0-9a-f]{4})_/gi, "_x005F_x$1_")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Characters not allowed in XML 1.0 are dropped.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

function columnName(i: number) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** A single-sheet workbook of text cells; the header row is bold and frozen. */
export function writeXlsx(sheetName: string, header: readonly string[], rows: readonly (readonly string[])[], widths?: number[]): Uint8Array {
  const cell = (v: string, r: number, c: number, style = 0) =>
    `<c r="${columnName(c)}${r}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`;
  const all = [header, ...rows];
  const sheetRows = all
    .map((row, ri) => `<row r="${ri + 1}">${row.map((v, ci) => cell(v ?? "", ri + 1, ci, ri === 0 ? 1 : 2)).join("")}</row>`)
    .join("");
  const cols = widths?.length
    ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const name = escapeXml(sheetName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1");
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `${xml}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    "xl/styles.xml": strToU8(
      `${xml}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `${xml}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${sheetRows}</sheetData></worksheet>`,
    ),
  };
  return zipSync(files, { level: 6 });
}
