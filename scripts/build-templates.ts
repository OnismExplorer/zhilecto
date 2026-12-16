/**
 * Regenerates public/templates/zhilecto-questions-template.xlsx from the CSV template so both
 * templates always have the same columns and example rows.
 *   npx tsx scripts/build-templates.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import Papa from "papaparse";
import { writeXlsx } from "../src/features/import-export/xlsx";

const csv = readFileSync("public/templates/zhilecto-questions-template.csv", "utf8").replace(/^﻿/, "");
const [header, ...rows] = Papa.parse<string[]>(csv, { skipEmptyLines: true }).data;
writeFileSync(
  "public/templates/zhilecto-questions-template.xlsx",
  writeXlsx("题库", header, rows, [16, 40, 30, 50, 14, 18, 10, 24, 18, 10, 18, 18, 18, 18, 12, 12, 12, 12, 12, 12, 14, 12, 12, 30]),
);
console.log(`wrote template with ${rows.length} example row(s)`);
