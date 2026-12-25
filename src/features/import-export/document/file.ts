import type { Converted } from "./html";

const FILE_MAX = 50 * 1024 * 1024;

/** A document as Markdown, read in the browser by its extension; the converters load when needed. */
export async function fileToMarkdown(f: File, progress: (text: string) => void): Promise<Converted> {
  if (f.size > FILE_MAX) throw new Error("文件超过 50 MB，请先拆分。");
  if (/\.doc$/i.test(f.name)) throw new Error("旧的 .doc 格式读不了，请在 Word 或 WPS 里另存为 .docx。");
  if (/\.pdf$/i.test(f.name)) {
    const { pdfFileToMarkdown } = await import("./pdf");
    return pdfFileToMarkdown(new Uint8Array(await f.arrayBuffer()), f.name, (n, all) => progress(`正在读取第 ${n} / ${all} 页…`));
  }
  if (/\.docx$/i.test(f.name)) {
    const { docxToMarkdown } = await import("./docx");
    return docxToMarkdown(new Uint8Array(await f.arrayBuffer()), f.name);
  }
  if (/\.html?$/i.test(f.name)) {
    const [{ clipboardToMarkdown }, { decodeHtml }] = await Promise.all([import("./web"), import("./charset")]);
    return { ...clipboardToMarkdown(decodeHtml(new Uint8Array(await f.arrayBuffer()), "")), title: f.name.replace(/\.html?$/i, "") };
  }
  if (/\.(txt|md|markdown)$/i.test(f.name)) return { title: f.name.replace(/\.\w+$/, ""), markdown: (await f.text()).replace(/\r\n?/g, "\n").trim(), images: [], notes: [] };
  throw new Error("支持 PDF、Word（.docx）、网页（.html）和文本文件。");
}
