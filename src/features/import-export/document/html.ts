import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

/** An imported image: `name` is what the Markdown refers to it by. */
export type DocImage = { name: string; bytes: Uint8Array };
/** A document as Markdown, before it is cut into knowledge items. */
export type Converted = { title: string; markdown: string; images: DocImage[]; /** What did not come along. */ notes: string[]; source?: string };

export type Formula = { tex: string; display: boolean };
/** Formulas travel through the conversion as marks that nothing escapes. */
export const formulaMark = (i: number) => `\uE000${i}\uE001`;
export const putFormulas = (md: string, formulas: Formula[]) =>
  md
    // A displayed formula with a paragraph to itself.
    .replace(/^[ \t]*\uE000(\d+)\uE001[ \t]*$/gm, (_, n: string) => {
      const f = formulas[Number(n)];
      return f ? `$$\n${f.tex}\n$$` : "";
    })
    .replace(/\uE000(\d+)\uE001/g, (_, n: string) => {
      const f = formulas[Number(n)];
      return f ? (f.display ? `\n\n$$\n${f.tex}\n$$\n\n` : `$${f.tex.replace(/\s*\n\s*/g, " ")}$`) : "";
    });

const processor = unified()
  .use(rehypeParse, { fragment: true })
  .use(rehypeRemark)
  .use(remarkGfm)
  .use(remarkStringify, { bullet: "-", emphasis: "*", strong: "*", fences: true, rule: "-", listItemIndent: "one" });

/** HTML (of a converted Word file, an article or the clipboard) as Markdown (pure). Scripts and styles are dropped. */
export function htmlToMarkdown(html: string, formulas: Formula[] = []): string {
  return tidyMarkdown(putFormulas(String(processor.processSync(html)), formulas));
}

export function tidyMarkdown(md: string): string {
  return md
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b\u200c\u2060\ufeff]/g, "")
    .replace(/&#x20;|&#x9;/g, " ")
    // Emphasis around nothing, and headings that are only a picture's frame.
    .replace(/(\*\*|__)\s*\1/g, "")
    .replace(/^#{1,6}[ \t]*$/gm, "")
    .replace(/^#{1,6} .*$/gm, (h) => h.replace(/\*\*(.+?)\*\*/g, "$1"))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
