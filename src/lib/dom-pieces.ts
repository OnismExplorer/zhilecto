import type { Piece } from "./cloze";

const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre, dd, dt";

/** A formula is drawn from many small parts: a range that starts or ends inside one takes all of it. */
export function snapToFormulas(range: Range): Range {
  const out = range.cloneRange();
  const formula = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest(".katex");
  const first = formula(range.startContainer);
  const last = formula(range.endContainer);
  if (first) out.setStartBefore(first);
  if (last) out.setEndAfter(last);
  return out;
}

/** What a range shows, as text, code and formulas. */
export function piecesOf(range: Range): Piece[] {
  const out: Piece[] = [];
  const add = (kind: Piece["kind"], text: string) => {
    const last = out.at(-1);
    if (last && last.kind === kind && kind === "text") last.text += text;
    else if (text) out.push({ kind, text });
  };
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) return add("text", (node.textContent ?? "").replace(/\s+/g, " "));
    if (!(node instanceof Element) && !(node instanceof DocumentFragment)) return;
    if (node instanceof Element) {
      if (node.matches(".katex")) return add("math", node.querySelector("annotation")?.textContent?.trim() ?? node.textContent ?? "");
      if (node.matches("pre")) return add("text", `\n\`\`\`\n${node.textContent ?? ""}\n\`\`\`\n`);
      if (node.matches("code")) return add("code", node.textContent ?? "");
      if (node.matches("svg, button, style, script")) return;
      if (node.matches("br")) return add("text", "\n");
    }
    node.childNodes.forEach(visit);
    if (node instanceof Element && node.matches(BLOCK)) add("text", "\n");
  };
  // Inside one code span (or formula) the clone is bare text.
  const whole = (range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)!;
  if (whole.closest(".katex")) return [{ kind: "math", text: whole.closest(".katex")!.querySelector("annotation")?.textContent?.trim() ?? "" }];
  if (whole.closest("code") && !whole.closest("pre")) return [{ kind: "code", text: range.toString() }];
  visit(range.cloneContents());
  return out;
}

/** The paragraph, item or cell a node is in (never outside `root`). */
export function blockOf(node: Node, root: Element): Element {
  const el = (node instanceof Element ? node : node.parentElement)?.closest(BLOCK);
  return el && root.contains(el) ? el : root;
}

/** The nearest heading above a node inside `root`. */
export function headingAbove(node: Node, root: Element): string {
  let found = "";
  for (const h of root.querySelectorAll("h1, h2, h3, h4")) {
    if (!(h.compareDocumentPosition(node) & (Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY))) break;
    found = h.querySelector(".katex") ? "" : (h.textContent ?? "").trim();
  }
  return found;
}

/** Ranges of the text whose letters and digits are one of `keys` (see matchKey). */
export function findKeys(root: Element, keys: string[]): Range[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let all = "";
  const at: { node: Text; offset: number }[] = [];
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest(".katex, svg, pre")) continue;
    for (let i = 0; i < n.data.length; i++) {
      for (const c of n.data[i].normalize("NFKC").toLowerCase()) {
        if (!/[\p{L}\p{N}]/u.test(c)) continue;
        all += c;
        at.push({ node: n, offset: i });
      }
    }
  }
  return keys.flatMap((key) => {
    const i = key.length > 3 ? all.indexOf(key) : -1;
    if (i < 0) return [];
    const range = document.createRange();
    range.setStart(at[i].node, at[i].offset);
    const last = at[i + key.length - 1];
    range.setEnd(last.node, last.offset + 1);
    return [range];
  });
}
