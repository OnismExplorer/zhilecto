import { formulaMark, htmlToMarkdown, type Converted, type Formula } from "./html";

const absolute = (value: string | null, base: string | undefined, protocols: string[]) => {
  if (!value) return null;
  try {
    const u = new URL(value, base);
    return protocols.includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Takes formulas out of the page's own rendering, puts addresses in full, tidies code blocks. */
function prepare(doc: Document, base: string | undefined): Formula[] {
  const formulas: Formula[] = [];
  const put = (el: Element, tex: string | null | undefined, display: boolean) => {
    if (tex?.trim()) el.replaceWith(doc.createTextNode(formulaMark(formulas.push({ tex: tex.trim(), display }) - 1)));
  };
  doc.querySelectorAll(".katex-display").forEach((el) => put(el, el.querySelector("annotation")?.textContent, true));
  doc.querySelectorAll(".katex").forEach((el) => put(el, el.querySelector("annotation")?.textContent, false));
  doc.querySelectorAll<HTMLScriptElement>('script[type^="math/tex"]').forEach((el) => {
    if (el.previousElementSibling?.matches(".MathJax, .MathJax_Display, .MathJax_Preview")) el.previousElementSibling.remove();
    put(el, el.textContent, /display/.test(el.type));
  });
  doc.querySelectorAll("[data-tex]").forEach((el) => put(el, el.getAttribute("data-tex"), /\\\\|\\begin/.test(el.getAttribute("data-tex") ?? "")));
  doc.querySelectorAll<HTMLImageElement>("img[eeimg], img.math, img.tex, img.latex").forEach((el) => put(el, el.getAttribute("alt"), false));

  doc.querySelectorAll("script, style, noscript, template, iframe, .MathJax_Preview, .gutter, .line-numbers-rows, .hljs-ln-numbers").forEach((el) => el.remove());
  doc.querySelectorAll("pre").forEach((pre) => {
    // One <code> or block for each line: they are lines, not one word after another.
    const rows = pre.querySelectorAll("code").length > 1 ? pre.querySelectorAll("code") : pre.querySelectorAll(":scope > code > div, :scope > div, :scope li");
    const language = /(?:language|lang|brush:\s*)-?([\w+#-]+)/.exec(`${pre.className} ${pre.querySelector("code")?.className ?? ""}`)?.[1] ?? pre.getAttribute("data-lang") ?? "";
    pre.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    const text = rows.length > 1 ? [...rows].map((r) => (r.textContent ?? "").replace(/\n$/, "")).join("\n") : (pre.textContent ?? "");
    const code = doc.createElement("code");
    if (language && language !== "none") code.className = `language-${language.toLowerCase()}`;
    code.textContent = text.replace(/\u00a0/g, " ").replace(/^\n+|\s+$/g, "");
    pre.replaceChildren(code);
  });
  doc.querySelectorAll("img").forEach((img) => {
    const src = [img.getAttribute("data-src"), img.getAttribute("data-original"), img.getAttribute("data-actualsrc"), img.getAttribute("src")].map((s) => absolute(s, base, ["https:", "http:"])).find(Boolean);
    if (src) img.setAttribute("src", src.replace(/^http:/, "https:"));
    else img.remove();
  });
  doc.querySelectorAll("a[href]").forEach((a) => {
    const href = absolute(a.getAttribute("href"), base, ["https:", "http:", "mailto:"]);
    if (href && !(base && href.startsWith(`${base.split("#")[0]}#`))) a.setAttribute("href", href);
    else a.replaceWith(...a.childNodes);
  });
  // Sites hide the text until their scripts have run; those never run here.
  doc.querySelectorAll("[style]").forEach((el) => el.removeAttribute("style"));
  return formulas;
}

/** The article of a web page as Markdown. The page is only read, never shown or run. */
export async function webPageToMarkdown(html: string, url: string): Promise<Converted> {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const formulas = prepare(doc, url);
  const heading = doc.querySelector("#activity-name, article h1, main h1, h1")?.textContent?.trim();
  const { Readability } = await import("@mozilla/readability");
  const article = new Readability(doc, { keepClasses: true, charThreshold: 80 }).parse();
  const markdown = article?.content ? htmlToMarkdown(article.content, formulas) : "";
  if (markdown.replace(/\s/g, "").length < 40) throw new Error("没有从这个网页读到正文：可能要登录，或内容由脚本生成。可以在浏览器里打开它，全选复制后粘贴到这里。");
  // "标题 - 某某博客": the heading of the page is the title without the site.
  const named = article?.title?.trim() ?? "";
  const title = heading && heading.length <= 200 && (!named || named.includes(heading)) ? heading : named || new URL(url).hostname;
  // The title often stands at the top of the text again.
  const same = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "");
  const body = markdown.replace(/^#{1,2} (.+)\n+/, (whole, t: string) => (same(t) && same(title).startsWith(same(t)) ? "" : whole));
  return { title, markdown: body, images: [], notes: [], source: url };
}

/** What was copied from a page, Word, 飞书 or Notion, as Markdown. */
export function clipboardToMarkdown(html: string): Converted {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const formulas = prepare(doc, undefined);
  const markdown = htmlToMarkdown(doc.body.innerHTML, formulas);
  const first = /^#{1,3} (.+)$/m.exec(markdown)?.[1] ?? markdown.split("\n").find((l) => l.trim()) ?? "";
  return { title: first.replace(/[*`_\\#>-]/g, "").trim().slice(0, 60) || "粘贴的内容", markdown, images: [], notes: [] };
}
