import { SYMBOLS } from "@/lib/math-text";
import { one, type Xml } from "@/lib/xml";

/** Word equations (OMML) as TeX (pure). What has no counterpart keeps its content. */
const NAMES = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "lg", "exp", "lim", "max", "min", "sup", "inf", "det", "dim", "ker", "gcd", "deg", "arg", "Pr"]);
/** The first command for each sign, so that ≤ is \le and → is \to. */
const TEX = new Map<string, string>();
for (const [name, sign] of Object.entries(SYMBOLS)) if (sign.length === 1 && !/[\w|{}\\<>\s]/.test(sign) && !TEX.has(sign)) TEX.set(sign, `\\${name}`);
const ACCENTS: Record<string, string> = { "\u0302": "hat", "^": "hat", "\u0304": "bar", "\u0305": "overline", "¯": "bar", "‾": "overline", "\u20d7": "vec", "→": "vec", "\u0303": "tilde", "~": "tilde", "\u0307": "dot", "˙": "dot", "\u0308": "ddot", "¨": "ddot", "\u030c": "check" };
const DELIMITER: Record<string, string> = { "{": "\\{", "}": "\\}", "⌊": "\\lfloor", "⌋": "\\rfloor", "⌈": "\\lceil", "⌉": "\\rceil", "⟨": "\\langle", "⟩": "\\rangle", "‖": "\\|", "": "." };

function chars(text: string): string {
  let out = "";
  // Letters of the mathematical alphabets (𝑥) are ordinary letters here.
  for (const c of text.normalize("NFKC")) {
    const cmd = TEX.get(c);
    if (cmd) out += `${cmd} `;
    else if (c === "−") out += "-";
    else if ("{}%#&_$".includes(c)) out += `\\${c}`;
    else if (c === "\\") out += "\\backslash ";
    else out += c;
  }
  return out;
}

const val = (node: Xml, path: string) => one(node, path)?.attrs["m:val"];
const group = (s: string) => {
  const t = s.trim();
  return /^[A-Za-z0-9]$/.test(t) ? t : `{${t}}`;
};
const script = (mark: "^" | "_", s: string) => (s.trim() ? `${mark}${group(s)}` : "");
/** What a script stands on: one sign, or a group. */
const base = (s: string) => (/^(\\?[A-Za-z]+|.)$/.test(s.trim()) || /^\\left.*\\right\S*$/.test(s.trim()) ? s.trim() : `{${s.trim()}}`);

export function ommlToTex(node: Xml): string {
  const kid = (name: string) => {
    const k = one(node, `m:${name}`);
    return k ? ommlToTex(k) : "";
  };
  const each = (name: string) => node.children.filter((c) => c.name === `m:${name}`);
  switch (node.name) {
    case "m:r": {
      const text = node.children.filter((c) => c.name === "m:t").map((c) => c.text).join("");
      if (/[\u3400-\u9fff]/.test(text)) return `\\text{${text.replace(/[{}\\$]/g, "")}}`;
      const upright = val(node, "m:rPr/m:sty") === "p";
      return NAMES.has(text.trim()) ? `\\${text.trim()} ` : upright && /^[A-Za-z]{2,}$/.test(text.trim()) ? `\\mathrm{${text.trim()}}` : chars(text);
    }
    case "m:f": {
      const type = val(node, "m:fPr/m:type");
      if (type === "lin") return `${kid("num")}/${kid("den")}`;
      return type === "noBar" ? `{${kid("num")} \\atop ${kid("den")}}` : `\\frac{${kid("num").trim()}}{${kid("den").trim()}}`;
    }
    case "m:sSup":
      return `${base(kid("e"))}${script("^", kid("sup"))}`;
    case "m:sSub":
      return `${base(kid("e"))}${script("_", kid("sub"))}`;
    case "m:sSubSup":
      return `${base(kid("e"))}${script("_", kid("sub"))}${script("^", kid("sup"))}`;
    case "m:sPre":
      return `{}${script("_", kid("sub"))}${script("^", kid("sup"))}${kid("e")}`;
    case "m:rad": {
      const degree = kid("deg").trim();
      return degree ? `\\sqrt[${degree}]{${kid("e").trim()}}` : `\\sqrt{${kid("e").trim()}}`;
    }
    case "m:nary": {
      const sign = val(node, "m:naryPr/m:chr") ?? "∫";
      const sub = val(node, "m:naryPr/m:subHide");
      const sup = val(node, "m:naryPr/m:supHide");
      const on = (v?: string) => v === "1" || v === "on" || v === "true";
      const op = { "∬": "\\iint", "∭": "\\iiint", "∮": "\\oint", "⋃": "\\bigcup", "⋂": "\\bigcap", "∐": "\\coprod", "⋁": "\\bigvee", "⋀": "\\bigwedge", "∑": "\\sum", "∏": "\\prod", "∫": "\\int" }[sign] ?? chars(sign).trim();
      return `${op}${on(sub) ? "" : script("_", kid("sub"))}${on(sup) ? "" : script("^", kid("sup"))} ${group(kid("e"))}`;
    }
    case "m:d": {
      const side = (name: string, fallback: string) => {
        const v = val(node, `m:dPr/m:${name}`) ?? fallback;
        return DELIMITER[v] ?? v;
      };
      const separator = val(node, "m:dPr/m:sepChr") ?? "|";
      const command = (s: string) => (/[A-Za-z]$/.test(s) ? `${s} ` : s);
      return `\\left${command(side("begChr", "("))}${each("e").map(ommlToTex).join(` ${separator} `)}\\right${command(side("endChr", ")"))}`;
    }
    case "m:func": {
      return `${kid("fName").trim()} ${group(kid("e"))}`;
    }
    case "m:limLow":
      return NAMES.has(kid("e").trim().replace(/^\\/, "")) ? `${kid("e").trim()}${script("_", kid("lim"))}` : `\\underset{${kid("lim")}}{${kid("e")}}`;
    case "m:limUpp":
      return `\\overset{${kid("lim")}}{${kid("e")}}`;
    case "m:acc": {
      const accent = ACCENTS[val(node, "m:accPr/m:chr") ?? "\u0302"] ?? "hat";
      const inside = kid("e").trim();
      return `\\${inside.length > 1 && accent === "hat" ? "widehat" : inside.length > 1 && accent === "vec" ? "overrightarrow" : accent}{${inside}}`;
    }
    case "m:bar":
      return `\\${val(node, "m:barPr/m:pos") === "bot" ? "underline" : "overline"}{${kid("e").trim()}}`;
    case "m:groupChr":
      return `\\${val(node, "m:groupChrPr/m:pos") === "top" ? "overbrace" : "underbrace"}{${kid("e").trim()}}`;
    case "m:m":
      return `\\begin{matrix}${each("mr").map((r) => r.children.filter((c) => c.name === "m:e").map((c) => ommlToTex(c).trim()).join(" & ")).join(" \\\\ ")}\\end{matrix}`;
    case "m:eqArr":
      return `\\begin{aligned}${each("e").map((e) => ommlToTex(e).trim().replace(/\\&/g, "&")).join(" \\\\ ")}\\end{aligned}`;
    default:
      return /Pr$/.test(node.name) ? "" : node.children.map(ommlToTex).join("");
  }
}

export const tidyTex = (tex: string) => tex.replace(/\s+/g, " ").replace(/ (?=[}^_)])/g, "").trim();
