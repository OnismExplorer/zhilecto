/**
 * The text of a PDF as Markdown (pure). A PDF only says where each piece of text stands, so lines,
 * paragraphs, headings (larger type), lists and code (monospaced type) are worked out from that;
 * running heads and page numbers are left out.
 */
export type PdfItem = { str: string; x: number; y: number; width: number; size: number; mono: boolean };
export type PdfPage = { width: number; height: number; items: PdfItem[] };

type Line = { text: string; x: number; right: number; y: number; size: number; mono: boolean; page: number; edge: boolean };

const CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const BULLET = /^[•●▪◦‣■□◆○·∙\uf0b7\uf06c\uf0a7]\s*/;
const NUMBERED = /^(\d{1,3})[.、)）]\s*(?=\S)/;
const CHAPTER = /^第\s*[一二三四五六七八九十百零\d]+\s*[章篇部]/;

/** Two pieces that meet: a space between words, none between Chinese characters. */
const glue = (a: string, b: string) => (!a || !b || /\s$/.test(a) || /^\s/.test(b) || (CJK.test(a.at(-1)!) && CJK.test(b[0])) ? "" : " ");

function linesOf(page: PdfPage, n: number): Line[] {
  const out: Line[] = [];
  let parts: PdfItem[] = [];
  const flush = () => {
    const shown = parts.filter((p) => p.str.trim());
    if (shown.length) {
      let text = "";
      let end = shown[0].x;
      for (const p of parts) {
        if (!p.str) continue;
        const gap = p.x - end;
        if (text && gap > p.size * 0.18 && !/\s$/.test(text) && !/^\s/.test(p.str)) text += p.mono ? " ".repeat(Math.max(1, Math.round(gap / (p.size * 0.6)))) : gap > p.size * 0.6 ? " " : glue(text, p.str);
        text += p.str;
        end = p.x + p.width;
      }
      const chars = (p: PdfItem) => p.str.trim().length;
      const size = [...shown].sort((a, b) => chars(b) - chars(a))[0].size;
      const y = shown[0].y;
      out.push({
        text: text.replace(/\s+$/, ""),
        x: shown[0].x,
        right: Math.max(...shown.map((p) => p.x + p.width)),
        y,
        size,
        mono: shown.reduce((k, p) => k + (p.mono ? chars(p) : -chars(p)), 0) > 0,
        page: n,
        edge: y > page.height * 0.92 || y < page.height * 0.08,
      });
    }
    parts = [];
  };
  for (const item of page.items) {
    const last = parts.findLast((p) => p.str.trim()) ?? parts.at(-1);
    // A raised or lowered mark (a superscript) stays on its line.
    if (last && item.str.trim() && (Math.abs(item.y - last.y) > Math.max(last.size, item.size) * 0.55 || item.x < last.x - last.size)) flush();
    parts.push(item);
  }
  flush();
  return out;
}

/** Heads and feet that come back page after page, and page numbers. */
function dropRunning(lines: Line[], pages: number): Line[] {
  const key = (l: Line) => l.text.replace(/\d+/g, "#").replace(/\s+/g, "");
  const seen = new Map<string, Set<number>>();
  for (const l of lines) if (l.edge) seen.set(key(l), (seen.get(key(l)) ?? new Set()).add(l.page));
  const often = Math.max(3, Math.ceil(pages * 0.3));
  return lines.filter((l) => !l.edge || !(/^[-–—\s]*(第\s*)?\d+(\s*页)?(\s*[/／]\s*(共\s*)?\d+(\s*页)?)?[-–—\s]*$/.test(l.text) || (seen.get(key(l))?.size ?? 0) >= often));
}

const escapeLine = (s: string) => s.replace(/([\\`*_[\]<])/g, "\\$1").replace(/^([#>+-])(?=\s)/, "\\$1");

export function pdfToMarkdown(pages: PdfPage[]): string {
  const lines = dropRunning(pages.flatMap(linesOf), pages.length);
  if (!lines.length) return "";
  // The size most of the text is set in.
  const weight = new Map<number, number>();
  const round = (n: number) => Math.round(n * 2) / 2;
  for (const l of lines) if (!l.mono) weight.set(round(l.size), (weight.get(round(l.size)) ?? 0) + l.text.length);
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? round(lines[0].size);
  const isHeading = (l: Line) => !l.mono && l.text.length <= 80 && !/[。；;，,]$/.test(l.text) && (round(l.size) >= body * 1.12 || (CHAPTER.test(l.text) && l.text.length <= 40)) && /[\p{L}\p{N}]/u.test(l.text) && !BULLET.test(l.text);
  const sizes = [...new Set(lines.filter((l) => isHeading(l) && round(l.size) >= body * 1.12).map((l) => round(l.size)))].sort((a, b) => b - a);
  const levelOf = (l: Line) => (round(l.size) >= body * 1.12 ? Math.min(3, sizes.indexOf(round(l.size)) + 1) : Math.min(3, sizes.length + 1));
  const right = new Map<number, number>();
  for (const l of lines) if (!l.mono && round(l.size) <= body * 1.12) right.set(l.page, Math.max(right.get(l.page) ?? 0, l.right));

  const out: string[] = [];
  let code: Line[] = [];
  const endCode = () => {
    if (!code.length) return;
    const left = Math.min(...code.map((l) => l.x));
    out.push(`\`\`\`\n${code.map((l) => " ".repeat(Math.max(0, Math.round((l.x - left) / (l.size * 0.6)))) + l.text).join("\n")}\n\`\`\``);
    code = [];
  };
  let paragraph = "";
  let list = false;
  const end = () => {
    if (paragraph.trim()) out.push(paragraph.trim());
    paragraph = "";
    list = false;
  };
  let prev: Line | null = null;
  for (const l of lines) {
    if (l.mono) {
      end();
      code.push(l);
      prev = l;
      continue;
    }
    endCode();
    if (isHeading(l)) {
      // A heading that runs over two lines.
      const again = prev && isHeading(prev) && !paragraph && round(prev.size) === round(l.size) && prev.page === l.page && prev.y - l.y < l.size * 1.8 && !CHAPTER.test(l.text) && round(l.size) >= body * 1.12;
      end();
      const text = escapeLine(l.text.trim());
      if (again && out.length) out[out.length - 1] += glue(out.at(-1)!, text) + text;
      else out.push(`${"#".repeat(levelOf(l))} ${text}`);
      prev = l;
      continue;
    }
    const text = l.text.trim();
    const bullet = BULLET.exec(text);
    const numbered = NUMBERED.exec(text);
    const full = prev && !prev.mono && !isHeading(prev) && prev.right >= (right.get(prev.page) ?? 0) - body * 2.2;
    const close = prev && (prev.page !== l.page || (prev.y > l.y && prev.y - l.y < Math.max(prev.size, l.size) * 2.1));
    const indented = prev && prev.page === l.page && l.x > prev.x + body * 1.4 && !list;
    if (bullet || (numbered && (!full || !paragraph || list))) {
      const item = `${bullet ? "- " : `${numbered![1]}. `}${escapeLine(text.slice((bullet ?? numbered)![0].length))}`;
      const joined = list;
      end();
      // Items of one list stand on neighbouring lines.
      if (joined && out.length) {
        paragraph = `${out.pop()}\n${item}`;
      } else paragraph = item;
      list = true;
    } else if (paragraph && close && !indented && (full || /[,，、]$/.test(paragraph))) {
      const next = escapeLine(text);
      paragraph = /[A-Za-z]-$/.test(paragraph) && /^[a-z]/.test(next) ? paragraph.slice(0, -1) + next : paragraph + glue(paragraph, next) + next;
    } else {
      end();
      paragraph = escapeLine(text);
    }
    prev = l;
  }
  end();
  endCode();
  return out.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}
