import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { parseXml } from "@/lib/xml";
import { formulaMark, htmlToMarkdown, type Converted, type DocImage, type Formula } from "./html";
import { ommlToTex, tidyTex } from "./omml";

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const UNPACKED_MAX = 300 * 1024 * 1024;

/** Equations become marks in ordinary runs: mammoth would drop them. */
function takeFormulas(xml: string): { xml: string; formulas: Formula[] } {
  const formulas: Formula[] = [];
  const run = (source: string, display: boolean) => {
    try {
      const tex = tidyTex(ommlToTex(parseXml(source)));
      return tex ? `<w:r><w:t>${formulaMark(formulas.push({ tex, display }) - 1)}</w:t></w:r>` : "";
    } catch {
      return "";
    }
  };
  const out = xml
    .replace(/<m:oMathPara\b[^>]*>[\s\S]*?<\/m:oMathPara>/g, (para) => (para.match(/<m:oMath\b[^>]*>[\s\S]*?<\/m:oMath>/g) ?? []).map((m) => run(m, true)).join(""))
    .replace(/<m:oMath\b[^>]*>[\s\S]*?<\/m:oMath>/g, (m) => run(m, false));
  return { xml: out, formulas };
}

/** A .docx file as Markdown: headings, lists, tables, links, pictures and equations. */
export async function docxToMarkdown(bytes: Uint8Array, fileName: string): Promise<Converted> {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > UNPACKED_MAX) throw new Error("too large");
        return true;
      },
    });
  } catch {
    throw new Error("文件打不开。请确认是 .docx（较新的 Word / WPS 格式），旧的 .doc 要先另存为 .docx。");
  }
  if (!files["word/document.xml"]) throw new Error("这不是 Word 文档。");
  const { xml, formulas } = takeFormulas(strFromU8(files["word/document.xml"]));
  files["word/document.xml"] = strToU8(xml);
  const packed = zipSync(files, { level: 0 });

  // The library's own browser build: bundling its sources brings a Node polyfill that evaluates code, which the site's policy blocks.
  const { default: mammoth } = await (typeof window === "undefined" ? import("mammoth") : import("mammoth/mammoth.browser.min.js"));
  const images: DocImage[] = [];
  let skipped = 0;
  const input = typeof window === "undefined" ? { buffer: Buffer.from(packed) } : { arrayBuffer: packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) as ArrayBuffer };
  const { value } = await mammoth.convertToHtml(input as { arrayBuffer: ArrayBuffer }, {
    styleMap: ["p[style-name='Title'] => h1.doc-title:fresh", "p[style-name='标题'] => h1.doc-title:fresh", ...[1, 2, 3, 4].map((n) => `p[style-name='标题 ${n}'] => h${n}:fresh`), "p[style-name='HTML Preformatted'] => pre:separator('\\n')", "p[style-name='Code'] => pre:separator('\\n')"],
    convertImage: mammoth.images.imgElement(async (image) => {
      const ext = IMAGE_TYPES[image.contentType];
      if (!ext) {
        skipped++;
        return { src: "" };
      }
      const name = `image-${images.length + 1}.${ext}`;
      const raw = atob(await image.readAsBase64String());
      images.push({ name, bytes: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
      return { src: name };
    }),
  });
  const notes = skipped ? [`${skipped} 张图片是网页不支持的格式（如 EMF），没有带过来`] : [];
  // The paragraph in the "Title" style names the document; it is not one of its chapters.
  const named = /^\s*<h1 class="doc-title">([\s\S]*?)<\/h1>/.exec(value);
  const markdown = htmlToMarkdown((named ? value.slice(named[0].length) : value).replace(/<img[^>]*src=""[^>]*>/g, ""), formulas);
  return { title: (named && htmlToMarkdown(named[1]).replace(/[*`\\]/g, "")) || fileName.replace(/\.docx$/i, ""), markdown, images, notes };
}
