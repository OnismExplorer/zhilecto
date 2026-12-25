import { argument } from "./math-text";

/**
 * TeX as problem statements use it, as Markdown (pure). Formulas stay formulas (`$…$`, `$$…$$`,
 * see lib/math); where only plain text fits (lists, reading aloud, the mini program) they become
 * Unicode signs: `$1 \le n \le 10^5$` → 1 ≤ n ≤ 10⁵.
 */
/** A formula inside Markdown. */
function mathToMarkdown(tex: string, display: boolean): string {
  const body = tex.trim().replace(/\s*\n\s*/g, display ? "\n" : " ");
  return !body ? "" : display ? `\n\n$$\n${body}\n$$\n\n` : `$${body}$`;
}

/** `$$$…$$$` is how Codeforces writes a formula inside a line. */
const MATH = /\$\$\$([^$]+?)\$\$\$|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$((?:\\.|[^$\\])+?)\$/g;

/** Formulas in a Markdown statement, outside its code, written the way the site reads them. */
export function plainMath(md: string): string {
  return md
    .split(/(^ {0,3}(?:`{3,}|~{3,})[\s\S]*?^ {0,3}(?:`{3,}|~{3,})[ \t]*$|`[^`\n]+`)/m)
    .map((part, i) => (i % 2 ? part : part.replace(MATH, (_, i, a, b, c, d) => mathToMarkdown(i ?? a ?? b ?? c ?? d, a !== undefined || b !== undefined))))
    .join("");
}

/** Replaces every `\name{…}` (with `count` arguments), innermost text converted first by `fn`'s caller. */
function replaceCommand(s: string, names: string[], count: number, fn: (...args: string[]) => string): string {
  const re = new RegExp(`\\\\(?:${names.join("|")})(?![A-Za-z])\\*?`, "g");
  let out = "";
  let at = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    let end = m.index + m[0].length;
    // Optional arguments, as in \includegraphics[width=5cm]{…}.
    const optional = /^\s*\[[^\]]*\]/.exec(s.slice(end));
    if (optional) end += optional[0].length;
    const args: string[] = [];
    while (args.length < count && s[end] === "{") {
      const a = argument(s, end);
      if (!a) break;
      args.push(a.text);
      end = a.end;
    }
    if (args.length < count) continue;
    out += s.slice(at, m.index) + fn(...args);
    at = re.lastIndex = end;
  }
  return out + s.slice(at);
}

/** A TeX statement section (Polygon's subset of olymp.sty) as Markdown. */
export function texToMarkdown(tex: string): string {
  const kept: string[] = [];
  const keep = (s: string) => `\uE000${kept.push(s) - 1}\uE001`;
  let s = tex.replace(/\r\n?/g, "\n");
  s = s.replace(/\\begin\{(lstlisting|verbatim)\}(?:\[[^\]]*\])?\n?([\s\S]*?)\\end\{\1\}/g, (_, _e, code: string) => keep(`\n\n\`\`\`\n${code.replace(/\s+$/, "")}\n\`\`\`\n\n`));
  s = s.replace(/(^|[^\\])%.*$/gm, "$1").replace(/(\\[A-Za-z]+)\*(?=\s*[{[])/g, "$1");
  s = s.replace(MATH, (_, i, a, b, c, d) => keep(mathToMarkdown(i ?? a ?? b ?? c ?? d, a !== undefined || b !== undefined)));
  s = s.replace(/\\begin\{(equation|align|gather|displaymath)\*?\}([\s\S]*?)\\end\{\1\*?\}/g, (_, env: string, m: string) => {
    const inner = env === "align" ? "aligned" : env === "gather" ? "gathered" : null;
    return keep(mathToMarkdown(inner ? `\\begin{${inner}}${m}\\end{${inner}}` : m, true));
  });
  s = s.replace(/\\([%_&#${}])/g, (_, c: string) => keep(c === "_" || c === "#" ? `\\${c}` : c));
  s = s.replace(/(?:``|'')([^\n]*?)''/g, "“$1”");
  s = s.replace(/[*`<[\]]/g, (c) => (c === "[" || c === "]" ? c : keep(`\\${c}`)));
  const inline = (fn: (t: string) => string) => (t: string) => (t.trim() ? fn(t.trim()) : "");
  // Outer commands come first; what is inside them is converted in the next rounds.
  for (let round = 0, before = ""; round < 6 && before !== s; round++) {
    before = s;
    s = replaceCommand(s, ["textbf", "bf", "bfseries"], 1, inline((t) => `**${t}**`));
    s = replaceCommand(s, ["textit", "it", "emph", "textsl"], 1, inline((t) => `*${t}*`));
    s = replaceCommand(s, ["texttt", "t", "tt", "verb"], 1, inline((t) => (t.includes("\uE000") ? t : `\`${t}\``)));
    s = replaceCommand(s, ["url"], 1, (u) => keep(`<${u}>`));
    s = replaceCommand(s, ["href"], 2, (u, t) => `[${t}](${keep(u)})`);
    s = replaceCommand(s, ["includegraphics", "epsfbox"], 1, (f) => keep(`\n\n![](${f.trim()})\n\n`));
    s = replaceCommand(s, ["section", "subsection", "subsubsection", "paragraph"], 1, (t) => `\n\n### ${t}\n\n`);
  }
  s = s.replace(/\\begin\{tabular\}\s*\{[^}]*\}([\s\S]*?)\\end\{tabular\}/g, (_, body: string) => {
    const rows = body.replace(/\\hline|\\cline\{[^}]*\}/g, "").split("\\\\").map((r) => r.trim()).filter(Boolean).map((r) => r.split("&").map((c) => c.trim().replace(/\n/g, " ").replace(/\|/g, "\\|")));
    const width = Math.max(1, ...rows.map((r) => r.length));
    const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
    return rows.length ? `\n\n${[line(rows[0]), keep(line(Array(width).fill("---"))), ...rows.slice(1).map(line)].join("\n")}\n\n` : "";
  });
  // Lists, inner ones first; an item goes on until the next one.
  for (let more = true; more; ) {
    more = false;
    s = s.replace(/\\begin\{(itemize|enumerate)\}(?:\[[^\]]*\])?((?:(?!\\begin\{(?:itemize|enumerate)\})[\s\S])*?)\\end\{\1\}/, (_, kind: string, body: string) => {
      more = true;
      const items = body.split(/\\item(?![A-Za-z])/).slice(1).map((t) => t.trim());
      return `\n\n${items.map((t, i) => `${kind === "itemize" ? "-" : `${i + 1}.`} ${t.replace(/\n+/g, "\n  ")}`).join("\n")}\n\n`;
    });
  }
  s = s
    .replace(/\\(?:begin|end)\{[^}]*\}(?:\{[^}]*\})?/g, "\n")
    .replace(/\\\\(?:\[[^\]]*\])?/g, "  \n")
    .replace(/\\(?:par|bigskip|medskip|smallskip|newline)(?![A-Za-z])/g, "\n\n")
    .replace(/\\(?:ldots|dots)(?![A-Za-z])/g, "…")
    .replace(/\\[,;: ]/g, " ")
    .replace(/\\[A-Za-z]+\*?/g, "")
    .replace(/[{}]/g, "")
    .replace(/~/g, " ")
    .replace(/<<|>>/g, (q) => (q === "<<" ? "«" : "»"))
    .replace(/(^|[^-])---(?!-)/g, "$1—")
    .replace(/(\d|\s)--(?=\d|\s)/g, "$1–");
  for (let i = 0; i < 4 && s.includes("\uE000"); i++) s = s.replace(/\uE000(\d+)\uE001/g, (_, n: string) => kept[Number(n)]);
  return s.replace(/^[ \t]+$/gm, "").replace(/[ \t]+$/gm, (w) => (w === "  " ? w : "")).replace(/(\S) {2,}(?=\S)/g, "$1 ").replace(/^[ \t]+(?=\S)/gm, (w) => (w.length > 1 && w.length < 5 ? w : "")).replace(/\n{3,}/g, "\n\n").trim();
}
