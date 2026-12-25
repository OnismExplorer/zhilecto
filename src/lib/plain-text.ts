import { mathAsText } from "./math";

/** One-line plain text from Markdown for previews (lists, graph labels): no fences, marks or links. */
export function mdToPlain(md: string, max = 200): string {
  const text = mathAsText(md)
    .replace(/```mermaid\b[\s\S]*?```/g, " （流程图） ")
    .replace(/```[\w-]*\n?([\s\S]*?)```/g, " $1 ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|\s)\*(\S[^*]*?)\*/g, "$1$2")
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
