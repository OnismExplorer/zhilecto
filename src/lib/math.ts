import { mathToText } from "./math-text";

/**
 * Formulas in Markdown (pure): `$…$`, `$$…$$`, `\(…\)` and `\[…\]`. Money and shell variables use
 * the same sign, so a dollar only opens a formula under the usual rules (Pandoc's): no space after
 * the opening one or before the closing one, no digit or letter right after it, and no Chinese in
 * between except in \text{…}.
 */
const CODE = /(^[ \t]{0,3}(?:>[ \t]?)*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]{0,3}(?:>[ \t]?)*\2[`~]*[ \t]*$|$(?![\s\S]))|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\3(?!`))/gm;
const FORMULA =
  /^([ \t]*)\$\$([\s\S]+?)\$\$[ \t]*$|\$\$([^\n]+?)\$\$|^([ \t]*)\\\[([\s\S]+?)\\\][ \t]*$|\\\((\S|[^\n]*?[\\^_=<>+][^\n]*?)\\\)|(?<![\\$\w])\$(?![\s$])((?:\\[^\n]|[^$\\\n])*?(?:\\[^\n]|[^$\\\s]))\$(?![\d\w$])/gm;
const CHINESE = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
const speaksChinese = (tex: string) => CHINESE.test(tex.replace(/\\(?:text\w*|mathrm|mbox|tag)\*?\{[^{}]*\}/g, ""));

type Found = { tex: string; display: boolean; /** Alone on its lines, indented by this much. */ indent: string | null };

/** Rewrites each formula, and what lies between them, leaving code alone. */
function map(md: string, formula: (f: Found) => string, between: (text: string) => string): string {
  let out = "";
  let at = 0;
  const prose = (text: string) => {
    let from = 0;
    for (const m of text.matchAll(FORMULA)) {
      const block = m[2] ?? m[5];
      const tex = (block ?? m[3] ?? m[6] ?? m[7]).trim();
      // A blank line ends a paragraph and with it whatever a lone $$ above it began.
      if (!tex || speaksChinese(tex) || (block !== undefined && /\n[ \t]*\n[ \t]*\S/.test(block.trim()))) continue;
      out += between(text.slice(from, m.index)) + formula({ tex, display: block !== undefined || m[3] !== undefined, indent: block === undefined ? null : (m[1] ?? m[4] ?? "") });
      from = m.index + m[0].length;
    }
    out += between(text.slice(from));
  };
  for (const m of md.matchAll(CODE)) {
    prose(md.slice(at, m.index));
    out += m[0];
    at = m.index + m[0].length;
  }
  prose(md.slice(at));
  return out;
}

/** The text as remark-math reads it: only real formulas keep their dollars. */
export function prepareMath(md: string): { source: string; math: boolean } {
  if (!/\$|\\[[(]/.test(md)) return { source: md, math: false };
  let math = false;
  const source = map(
    md,
    ({ tex, indent, display }) => {
      math = true;
      if (indent !== null) return `${indent}$$\n${tex.split("\n").map((l) => indent + l.trim()).filter((l) => l.trim()).join("\n")}\n${indent}$$`;
      const mark = display ? "$$" : "$";
      return `${mark}${tex.replace(/\s*\n\s*/g, " ")}${mark}`;
    },
    (text) => text.replace(/(?<!\\)\$/g, "\\$"),
  );
  if (!math) return { source: md, math };
  // A bar inside a table row would end its cell.
  return { source: source.replace(/^[ \t]*\|.*$/gm, (row) => row.replace(/(?<!\\)\$[^$]+\$/g, (f) => f.replace(/(?<!\\)\|/g, "\\vert "))), math };
}

/** The same Markdown with formulas as plain text (`$1 \le n$` → 1 ≤ n), for one-line previews and reading aloud. */
export function mathAsText(md: string, shown: (tex: string, display: boolean) => string = (tex) => mathToText(tex) ?? tex): string {
  if (!/\$|\\[[(]/.test(md)) return md;
  return map(md, (f) => shown(f.tex, f.display), (text) => text);
}
