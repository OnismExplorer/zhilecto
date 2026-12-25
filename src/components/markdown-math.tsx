import "katex/dist/katex.min.css";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import { MarkdownBody, type MarkdownProps } from "./markdown-body";

/** Drawn after the sanitizer, by KaTeX itself: no links, HTML or images from a formula (`trust` is off). */
const PLUGINS = {
  remark: [remarkMath],
  rehype: [[rehypeKatex, { strict: "ignore", trust: false, maxExpand: 500, maxSize: 20, errorColor: "var(--again)" }] as [typeof rehypeKatex, object]],
};

export default function MathMarkdown(props: MarkdownProps) {
  return <MarkdownBody {...props} plugins={PLUGINS} />;
}
