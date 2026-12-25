import { lazy, Suspense } from "react";
import { mathAsText, prepareMath } from "@/lib/math";
import { MarkdownBody, slugify, type MarkdownProps } from "./markdown-body";

export { safeUrl } from "./markdown-body";

/** Without a connection and never loaded before: formulas as plain text. */
const PlainMath = ({ children, ...props }: MarkdownProps) => <MarkdownBody {...props}>{mathAsText(children)}</MarkdownBody>;
const MathMarkdown = lazy(() => import("./markdown-math").catch(() => ({ default: PlainMath })));

/** Safe Markdown (see markdown-body), with formulas. The formula renderer is only loaded for texts that have one. */
export function Markdown({ children, ...props }: MarkdownProps) {
  if (!children.trim()) return null;
  const { source, math } = prepareMath(children);
  if (!math) return <MarkdownBody {...props}>{children}</MarkdownBody>;
  return (
    <Suspense fallback={<PlainMath {...props}>{children}</PlainMath>}>
      <MathMarkdown {...props}>{source}</MathMarkdown>
    </Suspense>
  );
}

/** Extracts level-2/3 headings for a table of contents. */
export function extractHeadings(markdown: string): { level: 2 | 3; text: string; id: string }[] {
  const out: { level: 2 | 3; text: string; id: string }[] = [];
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const m = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      const written = m[2].replace(/[*`~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "");
      out.push({ level: m[1].length as 2 | 3, text: mathAsText(written), id: slugify(written) });
    }
  }
  return out;
}
