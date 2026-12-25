import { mathToText } from "./math-text";

/**
 * 划线出题 (pure): a sentence picked in a note as words that can be blanked out. Code and formulas
 * are one word each; everything else is cut by the browser's own word segmentation.
 */
export type Piece = { kind: "text" | "code" | "math"; text: string };
export type Token = Piece & { /** Can be a blank (not punctuation or space). */ word: boolean };

/** Longer passages are turned into a question and answer instead of a fill-in. */
export const CLOZE_MAX = 500;
const WORD = /[\p{L}\p{N}]/u;
const SENTENCE_END = /[。！？!?；;\n]|\.(?=\s|$)/;

function words(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) return [...new Intl.Segmenter("zh", { granularity: "word" }).segment(text)].map((s) => s.segment);
  return text.match(/[A-Za-z0-9_.+#-]+|\s+|[^]/gu) ?? [];
}

export function tokenize(pieces: Piece[]): Token[] {
  return pieces.flatMap((p): Token[] => {
    if (p.kind !== "text") return p.text.trim() ? [{ ...p, word: true }] : [];
    const out: Token[] = [];
    for (const w of words(p.text)) {
      const last = out.at(-1);
      // "TCP/IP", "C++", "3.14", "Set-Cookie": signs between or after Latin letters and digits stay with them.
      if (last?.word && /[A-Za-z0-9+#]$/.test(last.text) && (/^[+#]+$/.test(w) || (/^[A-Za-z0-9]/.test(w) && !/\s$/.test(last.text) && /[-/._+#][A-Za-z0-9]*$/.test(last.text)))) last.text += w;
      else if (/^[A-Za-z0-9]/.test(w) && last && !last.word && /^[-/._]$/.test(last.text) && out.length > 1 && out.at(-2)!.word && /[A-Za-z0-9]$/.test(out.at(-2)!.text)) {
        out.pop();
        out.at(-1)!.text += last.text + w;
      } else out.push({ kind: "text", text: w, word: WORD.test(w) });
    }
    return out;
  });
}

const ends = (t: Token) => t.kind === "text" && !t.word && SENTENCE_END.test(t.text);

/**
 * The whole sentence around what was picked, with the picked words blanked out. Nothing is blanked
 * when a sentence or more was picked: which words matter is then for the reader to say.
 */
export function sentenceAround(before: Token[], picked: Token[], after: Token[]): { tokens: Token[]; hidden: number[] } {
  const start = before.findLastIndex(ends) + 1;
  const stop = picked.length && ends(picked.at(-1)!) ? 0 : after.findIndex(ends);
  const head = before.slice(start);
  const tail = after.slice(0, stop < 0 ? undefined : picked.length && ends(picked.at(-1)!) ? 0 : stop + 1);
  const tokens = [...head, ...picked, ...tail];
  const whole = !head.some((t) => t.word) && !tail.some((t) => t.word);
  const hidden = whole || picked.some(ends) || picked.filter((t) => t.word).length > 12 ? [] : picked.flatMap((t, i) => (t.word ? [head.length + i] : []));
  // Blank space around the sentence is not part of it.
  const lead = tokens.findIndex((t) => t.text.trim());
  if (lead < 0) return { tokens: [], hidden: [] };
  const last = tokens.findLastIndex((t) => t.text.trim());
  return { tokens: tokens.slice(lead, last + 1), hidden: hidden.map((i) => i - lead) };
}

/** Text of the page as Markdown that shows the same. */
const escapeMd = (s: string) => s.replace(/[\\*_`[\]<$~|]/g, "\\$&").replace(/^(\s*)([#>+-]|\d+[.)])(?=\s)/gm, (_, sp: string, m: string) => `${sp}${m.slice(0, -1)}\\${m.slice(-1)}`);
const fence = (s: string) => (s.includes("`") ? `\`\` ${s} \`\`` : `\`${s}\``);
export const pieceToMd = (p: Piece) => (p.kind === "code" ? fence(p.text) : p.kind === "math" ? `$${p.text}$` : escapeMd(p.text));

/** Blanked words next to each other (also across a space) are one blank. */
export function blankRuns(tokens: Token[], hidden: Iterable<number>): { from: number; to: number }[] {
  const set = new Set(hidden);
  const runs: { from: number; to: number }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!set.has(i)) continue;
    const last = runs.at(-1);
    if (last && tokens.slice(last.to + 1, i).every((t) => t.kind === "text" && !t.text.trim())) last.to = i;
    else runs.push({ from: i, to: i });
  }
  return runs;
}

const cleanTex = (tex: string) => tex.trim();
/** What a learner may type for a blank: a formula in its plain form or as TeX. */
function acceptedFor(tokens: Token[]): string[] {
  const typed = tokens.map((t) => (t.kind === "math" ? (mathToText(t.text) ?? cleanTex(t.text)) : t.text)).join("").trim();
  const source = tokens.map((t) => (t.kind === "math" ? cleanTex(t.text) : t.text)).join("").trim();
  // "|" separates the accepted answers in the form.
  return [...new Set([typed, source])].map((s) => s.replace(/\s*\|\s*/g, " ").slice(0, 200)).filter(Boolean);
}

export function buildCloze(tokens: Token[], hidden: Iterable<number>): { prompt: string; blanks: string[][]; full: string } {
  const runs = blankRuns(tokens, hidden);
  const merged = (from: number, to: number) => {
    // Neighbouring text is escaped together, so that "1." at the start is seen as one.
    let out = "";
    let text = "";
    for (const t of tokens.slice(from, to)) {
      if (t.kind === "text") text += t.text;
      else [out, text] = [out + escapeMd(text) + pieceToMd(t), ""];
    }
    return out + escapeMd(text);
  };
  let prompt = "";
  let at = 0;
  for (const r of runs) {
    prompt += `${merged(at, r.from)} ___ `;
    at = r.to + 1;
  }
  prompt += merged(at, tokens.length);
  return { prompt: prompt.replace(/ {2,}/g, " ").trim(), blanks: runs.map((r) => acceptedFor(tokens.slice(r.from, r.to + 1))), full: merged(0, tokens.length).trim() };
}

/** Letters and digits only: how a sentence of a question is found again in the note it came from. */
export const matchKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The sentence a fill-in was made from, as {@link matchKey}; "" when a blank has no answer to put back. */
export function clozeKey(prompt: string, blanks: string[][]): string {
  let i = 0;
  const filled = prompt.replace(/_{3,}/g, () => blanks[i++]?.[0] ?? "");
  return i === blanks.length ? matchKey(filled) : "";
}
