import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { decodeHtml } from "@/features/import-export/document/charset";
import { docxToMarkdown } from "@/features/import-export/document/docx";
import { htmlToMarkdown } from "@/features/import-export/document/html";
import { ommlToTex, tidyTex } from "@/features/import-export/document/omml";
import { pdfToMarkdown, type PdfItem } from "@/features/import-export/document/pdf-text";
import { packParts, splitAt, splitLevels } from "@/features/import-export/document/split";
import { parseMarkdownKnowledge } from "@/features/import-export/markdown";
import { parseXml } from "@/lib/xml";

const r = (s: string) => `<m:r><m:t>${s}</m:t></m:r>`;
const tex = (inner: string) => tidyTex(ommlToTex(parseXml(`<m:oMath>${inner}</m:oMath>`)));

describe("Word equations", () => {
  it("fractions, scripts, sums, roots, brackets and matrices", () => {
    expect(tex(`<m:f><m:num>${r("1")}</m:num><m:den>${r("n")}</m:den></m:f>`)).toBe("\\frac{1}{n}");
    expect(tex(`<m:sSubSup><m:e>${r("x")}</m:e><m:sub>${r("i")}</m:sub><m:sup>${r("n+1")}</m:sup></m:sSubSup>`)).toBe("x_i^{n+1}");
    expect(tex(`<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${r("i=1")}</m:sub><m:sup>${r("n")}</m:sup><m:e>${r("i")}</m:e></m:nary>`)).toBe("\\sum_{i=1}^n i");
    expect(tex(`<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${r("α≤β")}</m:e></m:rad>`)).toBe("\\sqrt{\\alpha \\le \\beta}");
    expect(tex(`<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e>${r("a")}</m:e></m:d>`)).toBe("\\left\\{a\\right.");
    expect(tex(`<m:m><m:mr><m:e>${r("1")}</m:e><m:e>${r("0")}</m:e></m:mr><m:mr><m:e>${r("0")}</m:e><m:e>${r("1")}</m:e></m:mr></m:m>`)).toBe("\\begin{matrix}1 & 0 \\\\ 0 & 1\\end{matrix}");
    expect(tex(`<m:func><m:fName><m:limLow><m:e>${r("lim")}</m:e><m:lim>${r("n→∞")}</m:lim></m:limLow></m:fName><m:e>${r("最大")}</m:e></m:func>`)).toBe("\\lim_{n\\to \\infty} {\\text{最大}}");
  });
});

describe("Word files", () => {
  const P = (text: string, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const docx = (body: string) =>
    zipSync({
      "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      "_rels/.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      "word/styles.xml": strToU8('<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="T"><w:name w:val="Title"/></w:style></w:styles>'),
      "word/_rels/document.xml.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="s1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
      "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>${body}</w:body></w:document>`),
    });
  it("title, headings, text and equations", async () => {
    const doc = await docxToMarkdown(docx(P("排序笔记", "T") + P("快排", "1") + `<w:p><w:r><w:t xml:space="preserve">平均 </w:t></w:r><m:oMath>${r("n")}</m:oMath><w:r><w:t>，费用 $5</w:t></w:r></w:p><w:p><m:oMathPara><m:oMath>${r("x=1")}</m:oMath></m:oMathPara></w:p>`), "a.docx");
    expect(doc).toMatchObject({ title: "排序笔记", markdown: "# 快排\n\n平均 $n$，费用 $5\n\n$$\nx=1\n$$", images: [] });
  });
  it("says so when it is not one", async () => {
    await expect(docxToMarkdown(strToU8("not a zip"), "a.docx")).rejects.toThrow(".docx");
    await expect(docxToMarkdown(zipSync({ "a.txt": strToU8("x") }), "a.docx")).rejects.toThrow("不是 Word");
  });
});

describe("PDF text", () => {
  const line = (str: string, y: number, over: Partial<PdfItem> = {}): PdfItem => ({ str, x: 72, y, width: str.length * 10, size: 11, mono: false, ...over });
  it("joins the lines of a paragraph, finds headings, lists and code, drops heads and page numbers", () => {
    const wide = "这一行写到了右边的边界为止所以下一行是接着的内容没有断开过".padEnd(30, "字");
    const page = (n: number) => ({
      width: 595,
      height: 842,
      items: [line("讲义", 820, { size: 9 }), line(`第 ${n} 页`, 20, { size: 9 }), line(`${n} 传输层`, 760, { size: 18 }), line(wide, 720), line("到这里结束。", 704), line("• 序号", 680), line("• 确认", 664), line("if (a_b) {", 640, { mono: true, size: 10 }), line("return;", 627, { mono: true, size: 10, x: 96 }), line("}", 614, { mono: true, size: 10 })],
    });
    const md = pdfToMarkdown([page(1), page(2), page(3)]);
    expect(md.split("\n\n").slice(0, 4)).toEqual(["# 1 传输层", `${wide}到这里结束。`, "- 序号\n- 确认", "```\nif (a_b) {\n    return;\n}\n```"]);
    expect(md).not.toMatch(/讲义|第 \d 页/);
  });
  it("English words keep their spaces, broken words are joined", () => {
    const md = pdfToMarkdown([{ width: 595, height: 842, items: [line("Transmission control pro-", 700, { width: 440 }), line("tocol is reli", 684, { width: 100 }), line("able.", 684, { x: 172, width: 30 })] }]);
    expect(md).toBe("Transmission control protocol is reliable.");
  });
});

describe("HTML and splitting", () => {
  it("lists, tables and code, without scripts", () => {
    expect(htmlToMarkdown('<h2>题</h2><script>x()</script><ol><li>一<ul><li>二</li></ul></li></ol><pre><code class="language-js">a_b*c\n</code></pre>')).toBe("## 题\n\n1. 一\n   - 二\n\n```js\na_b*c\n```");
  });
  it("cuts at headings but not inside code, and tells equal titles apart", () => {
    const md = "# 网络\n\n开头\n\n## 概述\n\na\n\n```sh\n## 不是标题\n```\n\n## TCP\n\n### 概述\n\nb\n\n## 概述\n\nc";
    expect(splitLevels(md)).toEqual([{ level: 2, parts: 4 }, ]);
    expect(splitAt(md, "文件名", 0)).toMatchObject([{ title: "网络" }]);
    const parts = splitAt(md, "文件名", 2);
    expect(parts.map((p) => p.title)).toEqual(["网络", "网络 · 概述", "TCP", "网络 · 概述 (2)"]);
    expect(parts[1].markdown).toContain("## 不是标题");
  });
  it("packs parts for the batch import, with the source address", async () => {
    const file = packParts([{ title: "a/b", markdown: "正文\n\n第二段" }], { images: [{ name: "image-1.png", bytes: new Uint8Array([1]) }], source: "https://x.test/a?b=1" }, "报告.docx");
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
    expect(Object.keys(files)).toEqual(["报告.docx/001 a-b.md", "报告.docx/image-1.png"]);
    expect(parseMarkdownKnowledge("x.md", strFromU8(files["报告.docx/001 a-b.md"]))).toMatchObject({ title: "a/b", sourceUrl: "https://x.test/a?b=1", summary: "正文", bodyMd: "第二段" });
    expect(parseMarkdownKnowledge("x.md", "---\nsource: javascript:alert(1)\n---\n# t\n\nb").sourceUrl).toBeNull();
  });
  it("reads GBK pages", () => {
    const gbk = new Uint8Array([...new TextEncoder().encode('<meta charset="gb2312">'), 0xd6, 0xd0, 0xce, 0xc4]);
    expect(decodeHtml(gbk, "text/html")).toContain("中文");
    expect(decodeHtml(new TextEncoder().encode("中文"), "text/html; charset=nonsense")).toBe("中文");
  });
});
