/**
 * TeX as problem statements use it, as Markdown (pure). The site renders no formulas, so math
 * becomes plain text with Unicode signs (`$1 \le n \le 10^5$` → 1 ≤ n ≤ 10⁵); a formula with a
 * command that has no plain form stays as it was written, in a code span.
 */
const SYMBOLS: Record<string, string> = {
  le: "≤", leq: "≤", leqslant: "≤", ge: "≥", geq: "≥", geqslant: "≥", ne: "≠", neq: "≠", lt: "<", gt: ">", ll: "≪", gg: "≫", approx: "≈", equiv: "≡", sim: "∼", pm: "±", mp: "∓",
  times: "×", cdot: "·", div: "÷", ast: "∗", star: "⋆", circ: "∘", bullet: "•", oplus: "⊕", otimes: "⊗",
  dots: "…", ldots: "…", cdots: "…", dotsc: "…", dotsb: "…", vdots: "⋮", ddots: "⋱", infty: "∞", partial: "∂", nabla: "∇",
  sum: "∑", prod: "∏", int: "∫", in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖", emptyset: "∅", varnothing: "∅",
  to: "→", rightarrow: "→", longrightarrow: "→", leftarrow: "←", gets: "←", leftrightarrow: "↔", Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", iff: "⇔", implies: "⇒", mapsto: "↦",
  land: "∧", wedge: "∧", lor: "∨", vee: "∨", lnot: "¬", neg: "¬", forall: "∀", exists: "∃", mid: "|", vert: "|", lvert: "|", rvert: "|", Vert: "‖", parallel: "∥", perp: "⊥",
  lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", langle: "⟨", rangle: "⟩", lbrace: "{", rbrace: "}", backslash: "\\", ell: "ℓ", prime: "′", degree: "°", angle: "∠", triangle: "△",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  bmod: " mod ", mod: " mod ", log: "log", ln: "ln", lg: "lg", min: "min", max: "max", gcd: "gcd", lcm: "lcm", sin: "sin", cos: "cos", tan: "tan", exp: "exp", deg: "deg", det: "det", lim: "lim", arg: "arg",
  quad: " ", qquad: " ", left: "", right: "", big: "", Big: "", bigl: "", bigr: "", Bigl: "", Bigr: "", displaystyle: "", limits: "", nolimits: "", textstyle: "",
};
/** Commands that only change how their argument looks. */
const PLAIN = new Set(["text", "textrm", "textit", "textbf", "texttt", "mathrm", "mathit", "mathbf", "mathbb", "mathcal", "mathtt", "mathsf", "operatorname", "mbox", "hbox", "boldsymbol", "t", "tt", "bf", "it", "rm", "emph"]);
const SUP = Object.fromEntries([..."0123456789+-=()ni"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"][i]]));
const SUB = Object.fromEntries([..."0123456789+-=()aehijklmnoprstuvx"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"][i]]));

/** The `{…}` starting at `from` (or the single character or command there): its content and where it ends. */
function argument(s: string, from: number): { text: string; end: number } | null {
  let i = from;
  while (s[i] === " ") i++;
  if (i >= s.length) return null;
  if (s[i] !== "{") {
    const command = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
    return command ? { text: command[0], end: i + command[0].length } : { text: s[i], end: i + 1 };
  }
  for (let depth = 0, j = i; j < s.length; j++) {
    if (s[j] === "\\") j++;
    else if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return { text: s.slice(i + 1, j), end: j + 1 };
  }
  return null;
}

const wrap = (s: string) => (/^([\p{L}\p{N}.]+|\(.*\)|\|[^|]*\|)$/u.test(s) ? s : `(${s})`);

/** A formula as plain text, or null when it uses something without a plain form. */
export function mathToText(tex: string): string | null {
  let out = "";
  for (let i = 0; i < tex.length; ) {
    const ch = tex[i];
    if (ch === "^" || ch === "_") {
      const arg = argument(tex, i + 1);
      const inner = arg && mathToText(arg.text);
      if (!arg || inner === null) return null;
      const map = ch === "^" ? SUP : SUB;
      const chars = [...inner!.trim()];
      out += chars.length && chars.every((c) => map[c]) ? chars.map((c) => map[c]).join("") : ch === "^" && inner === "∘" ? "°" : `${ch}${wrap(inner!.trim())}`;
      i = arg.end;
    } else if (ch === "\\") {
      const name = /^\\([A-Za-z]+)\*?/.exec(tex.slice(i));
      if (!name) {
        const next = tex[i + 1] ?? "";
        if (",;:! ".includes(next)) out += next === "!" ? "" : " ";
        else if ("{}%_&#$|".includes(next)) out += next;
        else if (next === "\\") out += "\n";
        else return null;
        i += 2;
        continue;
      }
      i += name[0].length;
      const c = name[1];
      if (c in SYMBOLS) {
        out += SYMBOLS[c];
        // A space only ended the command: `\alpha x` is αx, but `a \le b` keeps the space before it.
        continue;
      }
      const one = argument(tex, i);
      if (PLAIN.has(c) && one) [out, i] = [out + (c.startsWith("text") || c === "mbox" ? one.text : (mathToText(one.text) ?? one.text)), one.end];
      else if (["frac", "dfrac", "tfrac", "binom", "pmod", "sqrt"].includes(c) && one) {
        const a = mathToText(one.text);
        const two = c === "pmod" || c === "sqrt" ? null : argument(tex, one.end);
        const b = two && mathToText(two.text);
        if (a === null || (two && b === null)) return null;
        if (c === "sqrt" && one.text === "[") return null;
        out += c === "pmod" ? ` (mod ${a})` : c === "sqrt" ? `√${wrap(a)}` : c === "binom" ? `C(${a}, ${b})` : `${wrap(a)}/${wrap(b ?? "")}`;
        i = two?.end ?? one.end;
      } else return null;
    } else if (ch === "{" || ch === "}") i++;
    else {
      out += ch === "~" ? " " : ch;
      i++;
    }
  }
  return out
    .replace(/ *([≤≥≠≪≫≈≡∈∉⊂⊆⊃⊇∪∩→←↔⇒⇐⇔∧∨]) */g, " $1 ")
    .replace(/([⌊⌈⟨]) +/g, "$1")
    .replace(/ +([⌋⌉⟩])/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

const escapeMd = (s: string) => s.replace(/[\\*_`<[\]]/g, "\\$&");
/** A formula inside Markdown. */
function mathToMarkdown(tex: string, display: boolean): string {
  const text = mathToText(tex.trim());
  const shown = text === null ? `\`${tex.trim().replace(/\s+/g, " ").replace(/`/g, "'")}\`` : escapeMd(text).replace(/\n+/g, "  \n");
  return display ? `\n\n${shown}\n\n` : shown;
}

const MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$((?:\\.|[^$\\])+?)\$/g;

/** Formulas in a Markdown statement, outside its code. */
export function plainMath(md: string): string {
  return md
    .split(/(^ {0,3}(?:`{3,}|~{3,})[\s\S]*?^ {0,3}(?:`{3,}|~{3,})[ \t]*$|`[^`\n]+`)/m)
    .map((part, i) => (i % 2 ? part : part.replace(MATH, (_, a, b, c, d) => mathToMarkdown(a ?? b ?? c ?? d, a !== undefined || b !== undefined))))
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
  s = s.replace(MATH, (_, a, b, c, d) => keep(mathToMarkdown(a ?? b ?? c ?? d, a !== undefined || b !== undefined)));
  s = s.replace(/\\begin\{(equation|align|gather|displaymath)\*?\}([\s\S]*?)\\end\{\1\*?\}/g, (_, _e, m: string) => keep(mathToMarkdown(m.replace(/&/g, ""), true)));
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
