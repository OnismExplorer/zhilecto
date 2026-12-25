import { strToU8, zipSync } from "fflate";
import { LIMITS } from "@/lib/validation/limits";
import { safeFileName } from "../markdown";
import type { Converted } from "./html";

export type Part = { title: string; markdown: string };
/** Headings outside code: level and text by line. */
function headings(lines: string[]): { line: number; level: number; text: string }[] {
  let fence = "";
  return lines.flatMap((l, line) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(l)?.[1];
    if (f && (!fence || (f[0] === fence[0] && f.length >= fence.length))) fence = fence ? "" : f;
    const m = fence || f ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
    return m ? [{ line, level: m[1].length, text: m[2] }] : [];
  });
}

const plainTitle = (s: string) => s.replace(/[*`]|\\(?=[^\w\s])/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim().slice(0, LIMITS.titleMax);

/** Levels that cut the document into more than one part, with how many parts each gives. */
export function splitLevels(md: string): { level: number; parts: number }[] {
  const found = headings(md.split("\n"));
  return [1, 2, 3].flatMap((level) => {
    const n = found.filter((h) => h.level === level).length;
    return n > 1 ? [{ level, parts: splitAt(md, "", level).length }] : [];
  });
}

/** The document cut at each heading of `level` (and above it); 0 keeps it whole. */
export function splitAt(md: string, title: string, level: number): Part[] {
  const lines = md.split("\n");
  const all = headings(lines);
  // A single first-level heading at the top is the document's title.
  const h1 = all.filter((h) => h.level === 1);
  const own = h1.length === 1 && h1[0].line === lines.findIndex((l) => l.trim()) ? h1[0] : null;
  const name = own ? plainTitle(own.text) : title;
  if (!level) return [{ title: name, markdown: (own ? lines.slice(own.line + 1) : lines).join("\n").trim() }];
  const cuts = all.filter((h) => h.level <= level && h !== own);
  const parts: Part[] = [{ title: name, markdown: lines.slice(own ? own.line + 1 : 0, cuts[0]?.line).join("\n").trim() }];
  cuts.forEach((c, i) => {
    // Its own headings move up with it: the part's title is its first level.
    const body = lines.slice(c.line + 1, cuts[i + 1]?.line);
    parts.push({ title: plainTitle(c.text), markdown: body.join("\n").trim() });
  });
  const kept = parts.filter((p) => p.markdown);
  const count = new Map<string, number>();
  for (const p of kept) count.set(p.title, (count.get(p.title) ?? 0) + 1);
  // "概述" in every chapter: say which document it is of, and number what is still the same.
  const seen = new Map<string, number>();
  return kept.map((p) => {
    let t = p.title || name;
    if ((count.get(p.title) ?? 0) > 1 && name && t !== name) t = `${name} · ${t}`.slice(0, LIMITS.titleMax);
    const n = (seen.get(t) ?? 0) + 1;
    seen.set(t, n);
    return { title: n > 1 ? `${t.slice(0, LIMITS.titleMax - 6)} (${n})` : t, markdown: p.markdown };
  });
}

/** The parts as the ZIP that 批量导入 reads: one .md each, with the pictures beside them. */
export function packParts(parts: Part[], doc: Pick<Converted, "images" | "source">, from: string): File {
  const dir = safeFileName(from, "文档");
  const files: Record<string, Uint8Array> = {};
  const meta = doc.source ? `---\nsource: ${JSON.stringify(doc.source)}\n---\n\n` : "";
  parts.forEach((p, i) => {
    files[`${dir}/${String(i + 1).padStart(3, "0")} ${safeFileName(p.title).slice(0, 60)}.md`] = strToU8(`${meta}# ${p.title.replace(/\n/g, " ")}\n\n${p.markdown}\n`);
  });
  for (const img of doc.images) files[`${dir}/${img.name}`] = img.bytes;
  return new File([zipSync(files, { level: 1 }) as Uint8Array<ArrayBuffer>], `${dir}.zip`, { type: "application/zip" });
}
