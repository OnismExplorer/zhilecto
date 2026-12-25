import { load, JSON_SCHEMA } from "js-yaml";
import { isSafeHttpUrl, normalizeNewlines, topicName, tagList } from "@/lib/validation/schemas";
import { LIMITS } from "@/lib/validation/limits";

export type MarkdownTaxonomy = { topic: string; tags: string[] };
export type ParsedMarkdownKnowledge = MarkdownTaxonomy & {
  title: string; summary: string; bodyMd: string; titleFromFile: boolean; /** `source` (or `url`) of the metadata, when it is a web address. */ sourceUrl: string | null; error?: string;
};

/** Explicit batch topic overrides file topics; common tags are appended, never silently truncated. */
export function resolveMarkdownTaxonomy(file: MarkdownTaxonomy, common: MarkdownTaxonomy): MarkdownTaxonomy & { error?: string } {
  const topic = topicName.safeParse(common.topic.trim() || file.topic);
  const tags = tagList.safeParse([...file.tags, ...common.tags]);
  if (!topic.success) return { topic: "", tags: [], error: topic.error.issues[0].message };
  if (!tags.success) return { topic: topic.data, tags: [], error: tags.error.issues[0].message };
  return { topic: topic.data, tags: tags.data };
}

/** Read only a leading YAML block; code fences and later thematic breaks remain Markdown. */
function frontMatter(text: string): MarkdownTaxonomy & { text: string; source?: string; error?: string } {
  const empty = { topic: "", tags: [] as string[] };
  const lines = text.split("\n");
  if (!/^---\s*$/.test(lines[0])) return { ...empty, text };
  const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line));
  if (end < 0) {
    return { ...empty, text, ...(/^\s*(topic|tags)\s*:/m.test(text)
      ? { error: "Markdown 元数据缺少结束分隔符 ---。" } : {}) };
  }
  const yaml = lines.slice(1, end).join("\n");
  const body = lines.slice(end + 1).join("\n");
  if (yaml.length > 16_384) return { ...empty, text: body, error: "Markdown 元数据不能超过 16,384 字符。" };
  try {
    const value: unknown = load(yaml, { schema: JSON_SCHEMA });
    if (value != null && (typeof value !== "object" || Array.isArray(value))) {
      return { ...empty, text: body, error: "Markdown 元数据必须是包含 topic、tags 的 YAML 对象。" };
    }
    const data = (value ?? {}) as Record<string, unknown>;
    const topic = topicName.safeParse(data.topic === undefined ? "" : data.topic);
    const tags = tagList.safeParse(data.tags === undefined ? [] : typeof data.tags === "string" ? [data.tags] : data.tags);
    if (!topic.success) return { ...empty, text: body, error: `Markdown 元数据 topic：${topic.error.issues[0].message}` };
    if (!tags.success) return { ...empty, text: body, error: `Markdown 元数据 tags：${tags.error.issues[0].message}` };
    const source = [data.source, data.url].find((v): v is string => typeof v === "string" && v.length <= LIMITS.sourceUrlMax && isSafeHttpUrl(v));
    return { text: body, topic: topic.data, tags: tags.data, ...(source ? { source } : {}) };
  } catch {
    return { ...empty, text: body, error: "Markdown 元数据 YAML 格式无效，请检查缩进、引号及重复字段。" };
  }
}

/**
 * One .md file → one knowledge item (GOAL §7.2). The first level-1 heading becomes the title
 * (file name otherwise); the remaining content is the body. The first plain paragraph is offered
 * as the one-line summary when it is short enough. Leading YAML topic/tags metadata is removed
 * before parsing the title and body; malformed taxonomy is reported to the import preview.
 */
export function parseMarkdownKnowledge(fileName: string, raw: string): ParsedMarkdownKnowledge {
  const meta = frontMatter(normalizeNewlines(raw.replace(/^﻿/, "")));
  const lines = meta.text.split("\n");
  let inFence = false;
  let titleIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) inFence = !inFence;
    if (!inFence && /^#\s+\S/.test(lines[i])) {
      titleIdx = i;
      break;
    }
  }
  const fallback = fileName.replace(/\.(md|markdown)$/i, "").trim() || "未命名知识点";
  const title = (titleIdx >= 0 ? lines[titleIdx].replace(/^#\s+/, "").replace(/\s+#+\s*$/, "").trim() : fallback).slice(
    0,
    LIMITS.titleMax,
  );
  const bodyLines = titleIdx >= 0 ? [...lines.slice(0, titleIdx), ...lines.slice(titleIdx + 1)] : lines;
  let bodyMd = bodyLines.join("\n").trim();

  // A short leading plain paragraph becomes the one-line summary (and leaves the body),
  // as long as some body content remains.
  let summary = "";
  const [firstPara, ...rest] = bodyMd.split(/\n\s*\n/);
  const remaining = rest.join("\n\n").trim();
  if (firstPara && remaining && !/^([#>\-*+|`]|\d+\.)/.test(firstPara.trim()) && firstPara.trim().length <= LIMITS.summaryMax) {
    summary = firstPara.trim().replace(/\n/g, " ");
    bodyMd = remaining;
  }
  return { title, summary, bodyMd, titleFromFile: titleIdx < 0, topic: meta.topic, tags: meta.tags, sourceUrl: meta.source ?? null,
    ...(meta.error ? { error: meta.error } : {}) };
}

/** Safe file name for exports (no path separators or control characters). */
export function safeFileName(name: string, fallback = "untitled") {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}
