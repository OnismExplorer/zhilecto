// Generated from src/lib/math-text.ts by scripts/miniprogram-math.mjs.
"use strict";Object.defineProperty(exports, "__esModule", {value: true}); function _nullishCoalesce(lhs, rhsFn) { if (lhs != null) { return lhs; } else { return rhsFn(); } } function _optionalChain(ops) { let lastAccessLHS = undefined; let value = ops[0]; let i = 1; while (i < ops.length) { const op = ops[i]; const fn = ops[i + 1]; i += 2; if ((op === 'optionalAccess' || op === 'optionalCall') && value == null) { return undefined; } if (op === 'access' || op === 'optionalAccess') { lastAccessLHS = value; value = fn(value); } else if (op === 'call' || op === 'optionalCall') { value = fn((...args) => value.call(lastAccessLHS, ...args)); lastAccessLHS = undefined; } } return value; }/**
 * A TeX formula as plain text with Unicode signs (pure): `1 \le n \le 10^5` → 1 ≤ n ≤ 10⁵.
 * miniprogram/utils/math-text.js is this file as CommonJS (`node scripts/miniprogram-math.mjs`), so
 * it uses no lookbehind, which older iPhones cannot parse.
 */
 const SYMBOLS = {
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
}; exports.SYMBOLS = SYMBOLS;
/** Commands that only change how their argument looks. */
const PLAIN = new Set(["text", "textrm", "textit", "textbf", "texttt", "mathrm", "mathit", "mathbf", "mathbb", "mathcal", "mathtt", "mathsf", "operatorname", "mbox", "hbox", "boldsymbol", "t", "tt", "bf", "it", "rm", "emph"]);
const SUP = Object.fromEntries([..."0123456789+-=()ni"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"][i]]));
const SUB = Object.fromEntries([..."0123456789+-=()aehijklmnoprstuvx"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"][i]]));

/** The `{…}` starting at `from` (or the single character or command there): its content and where it ends. */
 function argument(s, from) {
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
} exports.argument = argument;

const wrap = (s) => (/^([\p{L}\p{N}.]+|\(.*\)|\|[^|]*\|)$/u.test(s) ? s : `(${s})`);

/** A formula as plain text, or null when it uses something without a plain form. */
 function mathToText(tex) {
  let out = "";
  for (let i = 0; i < tex.length; ) {
    const ch = tex[i];
    if (ch === "^" || ch === "_") {
      const arg = argument(tex, i + 1);
      const inner = arg && mathToText(arg.text);
      if (!arg || inner === null) return null;
      const map = ch === "^" ? SUP : SUB;
      const chars = [...inner.trim()];
      out += chars.length && chars.every((c) => map[c]) ? chars.map((c) => map[c]).join("") : ch === "^" && inner === "∘" ? "°" : `${ch}${wrap(inner.trim())}`;
      i = arg.end;
    } else if (ch === "\\") {
      const name = /^\\([A-Za-z]+)\*?/.exec(tex.slice(i));
      if (!name) {
        const next = _nullishCoalesce(tex[i + 1], () => ( ""));
        if (",;:! ".includes(next)) out += next === "!" ? "" : " ";
        else if ("{}%_&#$|".includes(next)) out += next;
        else if (next === "\\") out += "\n";
        else return null;
        i += 2;
        continue;
      }
      i += name[0].length;
      const c = name[1];
      if (c in exports.SYMBOLS) {
        out += exports.SYMBOLS[c];
        // A space only ended the command: `\alpha x` is αx, but `a \le b` keeps the space before it.
        continue;
      }
      const one = argument(tex, i);
      if (PLAIN.has(c) && one) [out, i] = [out + (c.startsWith("text") || c === "mbox" ? one.text : (_nullishCoalesce(mathToText(one.text), () => ( one.text)))), one.end];
      else if (["frac", "dfrac", "tfrac", "binom", "pmod", "sqrt"].includes(c) && one) {
        const a = mathToText(one.text);
        const two = c === "pmod" || c === "sqrt" ? null : argument(tex, one.end);
        const b = two && mathToText(two.text);
        if (a === null || (two && b === null)) return null;
        if (c === "sqrt" && one.text === "[") return null;
        out += c === "pmod" ? ` (mod ${a})` : c === "sqrt" ? `√${wrap(a)}` : c === "binom" ? `C(${a}, ${b})` : `${wrap(a)}/${wrap(_nullishCoalesce(b, () => ( "")))}`;
        i = _nullishCoalesce(_optionalChain([two, 'optionalAccess', _ => _.end]), () => ( one.end));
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
} exports.mathToText = mathToText;
