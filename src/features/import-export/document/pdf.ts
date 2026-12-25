import { tidyMarkdown, type Converted } from "./html";
import { pdfToMarkdown, type PdfPage } from "./pdf-text";

const PAGES_MAX = 1500;

/** The text of a PDF as Markdown, read in the browser: the file is not sent anywhere. */
export async function pdfFileToMarkdown(bytes: Uint8Array, fileName: string, onProgress?: (page: number, pages: number) => void): Promise<Converted> {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const base = `/runtimes/pdfjs/${pdf.version}`;
  pdf.GlobalWorkerOptions.workerSrc = `${base}/pdf.worker.min.mjs`;
  const task = pdf.getDocument({ data: bytes, cMapUrl: `${base}/`, cMapPacked: true, disableFontFace: true, useSystemFonts: false });
  try {
    const doc = await task.promise.catch((err: Error) => {
      throw new Error(err.name === "PasswordException" ? "这个 PDF 加了密码，请先去掉密码再导入。" : "PDF 打不开，文件可能不完整。");
    });
    if (doc.numPages > PAGES_MAX) throw new Error(`最多 ${PAGES_MAX} 页，请先拆分。`);
    const pages: PdfPage[] = [];
    let pictures = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      onProgress?.(n, doc.numPages);
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      pages.push({
        width: view.width,
        height: view.height,
        items: content.items.flatMap((it) => {
          if (!("str" in it)) return [];
          const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
          // Text turned on its side (watermarks, axis labels) is no running text.
          if (Math.abs(it.transform[1]) > 0.01 * size) return [];
          return [{ str: it.str.normalize("NFKC") === it.str ? it.str : it.str.replace(/[\u2e80-\u2fdf\uf900-\ufaff\ufb00-\ufb06]/g, (c) => c.normalize("NFKC")), x: it.transform[4] - view.viewBox[0], y: it.transform[5] - view.viewBox[1], width: it.width, size, mono: content.styles[it.fontName]?.fontFamily === "monospace" }];
        }),
      });
      if (n <= 5 && !content.items.some((it) => "str" in it && it.str.trim())) pictures++;
      page.cleanup();
    }
    const chars = pages.reduce((k, p) => k + p.items.reduce((m, i) => m + i.str.trim().length, 0), 0);
    if (chars < 10 * doc.numPages && (pictures || chars < 10)) throw new Error("这个 PDF 里没有文字，应该是扫描件或图片。请截图或拍照，用「拍照录题」识别。");
    const info = (await doc.getMetadata().catch(() => null))?.info as { Title?: string } | undefined;
    const title = info?.Title?.trim();
    return {
      title: fileName.replace(/\.pdf$/i, "") || title || "未命名文档",
      markdown: tidyMarkdown(pdfToMarkdown(pages)),
      images: [],
      notes: ["PDF 只能取出文字：图片、表格线和公式不会带过来，标题和段落是按字号和位置推断的，请先检查一遍"],
    };
  } finally {
    void task.destroy();
  }
}
