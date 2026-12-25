/**
 * Batch Markdown import (P1): many .md files at once, or a ZIP archive with .md files and the
 * images they reference (e.g. an Obsidian / Notion / Typora export). Pure functions: unpacking,
 * parsing and image-reference resolution. Writing happens in import-service.
 */
import { unzipSync } from "fflate";
import { LIMITS } from "@/lib/validation/limits";
import { parseMarkdownKnowledge } from "./markdown";

export type BatchFile = { path: string; bytes: Uint8Array };

export type ImageRef = { raw: string; resolved: string | null };

export type BatchDoc = {
  sourceUrl?: string | null;
  path: string;
  title: string;
  summary: string;
  bodyMd: string;
  titleFromFile: boolean;
  topic: string;
  tags: string[];
  images: ImageRef[];
  error?: string;
};

export type Batch = { docs: BatchDoc[]; images: Map<string, Uint8Array>; fatal?: string; ignored: number };

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif)$/i;
const MD_EXT = /\.(md|markdown)$/i;
const MAX_UNCOMPRESSED = 200 * 1024 * 1024;

/** Normalizes a path inside the archive ("a/./b/../c.png" → "a/c.png"); null if it escapes. */
export function normalizePath(p: string): string | null {
  const out: string[] = [];
  for (const part of p.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

const dirname = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/** Markdown image targets that point into the archive (not URLs or existing attachments). */
const IMAGE_MD = /!\[([^\]]*)\]\(\s*(<[^>]+>|[^\s)]+)(\s+"[^"]*")?\s*\)/g;
const WIKI_IMAGE = /!\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/g;
const isLocal = (target: string) => !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(target);

/** Converts Obsidian-style ![[image.png]] embeds to standard Markdown images. */
export function normalizeWikiImages(md: string) {
  return md.replace(WIKI_IMAGE, (m, target: string) => (IMAGE_EXT.test(target.trim()) ? `![](${encodeURI(target.trim())})` : m));
}

export function resolveImages(docPath: string, md: string, available: Set<string>): ImageRef[] {
  const byName = new Map<string, string>();
  for (const p of available) {
    const base = p.split("/").pop()!.toLowerCase();
    if (!byName.has(base)) byName.set(base, p);
  }
  const refs: ImageRef[] = [];
  for (const m of md.matchAll(IMAGE_MD)) {
    const raw = m[2].replace(/^<|>$/g, "");
    if (!isLocal(raw) || refs.some((r) => r.raw === raw)) continue;
    let decoded = raw;
    try {
      decoded = decodeURI(raw);
    } catch {
      /* keep raw */
    }
    const joined = normalizePath(`${dirname(docPath)}/${decoded.split(/[?#]/)[0]}`);
    // Exports often flatten or relocate attachments: fall back to a unique file-name match.
    const resolved =
      joined && available.has(joined) ? joined : (byName.get(decoded.split("/").pop()!.toLowerCase()) ?? null);
    refs.push({ raw, resolved });
  }
  return refs;
}

/** Replaces resolved local image targets with attachment URLs. */
export function rewriteLocalImages(md: string, urls: Map<string, string>): string {
  return md.replace(IMAGE_MD, (whole, alt: string, target: string, title: string | undefined) => {
    const raw = target.replace(/^<|>$/g, "");
    const url = urls.get(raw);
    return url ? `![${alt}](${url}${title ?? ""})` : whole;
  });
}

/** Unpacks a ZIP (bounded) into files; skips directories and OS metadata. */
export function unzipBatch(zip: Uint8Array): { files: BatchFile[]; fatal?: string } {
  if (zip.byteLength > LIMITS.zipImportMaxBytes) return { files: [], fatal: "压缩包超过 50 MB，请拆分后导入。" };
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip, {
      filter: (f) => {
        if (f.name.endsWith("/") || /(^|\/)(__MACOSX|\.DS_Store)/.test(f.name)) return false;
        if (!MD_EXT.test(f.name) && !IMAGE_EXT.test(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNCOMPRESSED) throw new RangeError("too large");
        return true;
      },
    });
  } catch (err) {
    return { files: [], fatal: err instanceof RangeError ? "压缩包解压后超过 200 MB。" : "不是有效的 ZIP 压缩包。" };
  }
  const files: BatchFile[] = [];
  for (const [name, bytes] of Object.entries(entries)) {
    const path = normalizePath(name);
    if (path) files.push({ path, bytes });
  }
  return { files };
}

export function readBatch(files: BatchFile[]): Batch {
  const mdFiles = files.filter((f) => MD_EXT.test(f.path)).sort((a, b) => a.path.localeCompare(b.path, "zh"));
  const images = new Map(files.filter((f) => IMAGE_EXT.test(f.path)).map((f) => [f.path, f.bytes]));
  const ignored = files.length - mdFiles.length - images.size;
  if (!mdFiles.length) return { docs: [], images, ignored, fatal: "没有找到 .md 文件。" };
  if (mdFiles.length > LIMITS.markdownBatchMaxFiles) {
    return { docs: [], images, ignored, fatal: `一次最多导入 ${LIMITS.markdownBatchMaxFiles} 个 Markdown 文件，当前 ${mdFiles.length} 个。` };
  }
  const available = new Set(images.keys());
  const docs = mdFiles.map((f): BatchDoc => {
    const name = f.path.split("/").pop()!;
    const base = { path: f.path, title: name, summary: "", bodyMd: "", titleFromFile: true, topic: "", tags: [], images: [] };
    if (f.bytes.byteLength > LIMITS.markdownImportMaxBytes) return { ...base, error: "文件超过 1 MB" };
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(f.bytes);
    } catch {
      return { ...base, error: "不是 UTF-8 编码的文本" };
    }
    const parsed = parseMarkdownKnowledge(name, normalizeWikiImages(text));
    const doc = { ...base, ...parsed, images: resolveImages(f.path, parsed.bodyMd + "\n" + parsed.summary, available) };
    if (parsed.error) return doc;
    if (!parsed.bodyMd.trim()) return { ...doc, error: "除标题外没有正文" };
    if (parsed.bodyMd.length > LIMITS.markdownMax) return { ...doc, error: `正文超过 ${LIMITS.markdownMax.toLocaleString()} 字符` };
    return doc;
  });
  return { docs, images, ignored };
}
