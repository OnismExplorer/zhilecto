/**
 * The code editor (CodeMirror 6), loaded on demand by <CodeEditor>. Language modes are imported
 * only when a language is first used.
 */
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, indentUnit, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, placeholder as placeholderExt } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { CodingLanguage } from "@/lib/question-types";
import { completionSources } from "./completions";

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: "#7fd8ae" },
  { tag: [t.string, t.special(t.string), t.character, t.regexp], color: "#f2c879" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#f5a37f" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "#7c8a83", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: "#94c9ff" },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: "#c7a8ff" },
  { tag: [t.propertyName, t.attributeName], color: "#b9e4d2" },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: "#e9efeb" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "#aab7b0" },
  { tag: [t.meta, t.processingInstruction, t.annotation], color: "#e59bd0" },
  { tag: t.invalid, color: "#ff8080" },
]);

const theme = EditorView.theme(
  {
    "&": { color: "#e6ebe7", backgroundColor: "transparent", fontSize: "13.5px", height: "100%" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.65", overflow: "auto" },
    ".cm-content": { caretColor: "#7fd8ae", padding: "12px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#7fd8ae", borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "rgba(127, 216, 174, 0.22)" },
    ".cm-activeLine": { backgroundColor: "rgba(255, 255, 255, 0.035)" },
    ".cm-gutters": { backgroundColor: "transparent", color: "rgba(230, 235, 231, 0.32)", border: "none", paddingLeft: "6px" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "rgba(230, 235, 231, 0.7)" },
    ".cm-foldGutter .cm-gutterElement": { padding: "0 4px", cursor: "pointer" },
    ".cm-matchingBracket": { backgroundColor: "rgba(127, 216, 174, 0.18)", outline: "1px solid rgba(127, 216, 174, 0.45)", borderRadius: "2px" },
    ".cm-selectionMatch": { backgroundColor: "rgba(148, 201, 255, 0.14)" },
    ".cm-placeholder": { color: "rgba(230, 235, 231, 0.3)" },
    ".cm-tooltip": { border: "1px solid rgba(255,255,255,0.08)", backgroundColor: "#1d2722", borderRadius: "12px", boxShadow: "0 12px 32px rgba(0,0,0,0.35)", overflow: "hidden" },
    ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", fontSize: "12.5px", maxHeight: "16em", padding: "4px" },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { borderRadius: "7px", padding: "3px 8px", color: "#dfe7e2" },
    ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "rgba(127, 216, 174, 0.2)", color: "#ffffff" },
    ".cm-completionDetail": { color: "rgba(230,235,231,0.45)", fontStyle: "normal", marginLeft: "0.8em" },
    ".cm-completionMatchedText": { color: "#7fd8ae", textDecoration: "none", fontWeight: "600" },
    ".cm-panels": { backgroundColor: "#1d2722", color: "#e6ebe7" },
    ".cm-panels input, .cm-panels button": { fontSize: "12px" },
    ".cm-searchMatch": { backgroundColor: "rgba(242, 200, 121, 0.25)" },
  },
  { dark: true },
);

async function languageSupport(language: CodingLanguage): Promise<Extension> {
  switch (language) {
    case "javascript":
      return (await import("@codemirror/lang-javascript")).javascript();
    case "typescript":
      return (await import("@codemirror/lang-javascript")).javascript({ typescript: true });
    case "python":
      return (await import("@codemirror/lang-python")).python();
    case "java":
      return (await import("@codemirror/lang-java")).java();
    case "cpp":
    case "c":
      return (await import("@codemirror/lang-cpp")).cpp();
    case "go":
      return (await import("@codemirror/lang-go")).go();
    case "rust":
      return (await import("@codemirror/lang-rust")).rust();
    case "sql":
      return (await import("@codemirror/lang-sql")).sql();
    case "shell":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/shell")).shell);
    default:
      return [];
  }
}

async function languageExtensions(language: CodingLanguage): Promise<Extension> {
  return [
    await languageSupport(language),
    indentUnit.of(language === "go" ? "\t" : "    "),
    EditorState.tabSize.of(4),
    EditorState.languageData.of(() => completionSources(language).map((autocomplete) => ({ autocomplete }))),
  ];
}

export type EditorHandle = {
  setValue(value: string): void;
  setLanguage(language: CodingLanguage): Promise<void>;
  setReadOnly(readOnly: boolean): void;
  /** With the given selection, or the one it has. */
  focus(at?: { from: number; to: number }): void;
  destroy(): void;
};

export async function createEditor(
  parent: HTMLElement,
  options: {
    value: string;
    language: CodingLanguage;
    readOnly?: boolean;
    placeholder?: string;
    ariaLabel?: string;
    onChange(value: string): void;
    /** Ctrl/⌘ + Enter. */
    onSubmit?(): void;
  },
): Promise<EditorHandle> {
  const lang = new Compartment();
  const readOnly = new Compartment();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        foldGutter({ markerDOM: (open) => Object.assign(document.createElement("span"), { textContent: open ? "▾" : "▸" }) }),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ activateOnTyping: true, icons: false }),
        highlightActiveLine(),
        highlightSelectionMatches(),
        syntaxHighlighting(highlight),
        theme,
        EditorView.lineWrapping,
        keymap.of([
          ...(options.onSubmit ? [{ key: "Mod-Enter", run: () => (options.onSubmit?.(), true) }] : []),
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        options.placeholder ? placeholderExt(options.placeholder) : [],
        EditorView.contentAttributes.of({ "aria-label": options.ariaLabel ?? "代码", autocapitalize: "off", autocorrect: "off", spellcheck: "false" }),
        lang.of(await languageExtensions(options.language)),
        readOnly.of(EditorState.readOnly.of(!!options.readOnly)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) options.onChange(u.state.doc.toString());
        }),
      ],
    }),
  });
  let current = options.language;
  return {
    setValue(value) {
      if (value !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
    },
    async setLanguage(language) {
      if (language === current) return;
      current = language;
      const ext = await languageExtensions(language);
      if (current === language) view.dispatch({ effects: lang.reconfigure(ext) });
    },
    setReadOnly(value) {
      view.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(value)) });
    },
    focus(at) {
      const max = view.state.doc.length;
      if (at) view.dispatch({ selection: { anchor: Math.min(at.from, max), head: Math.min(at.to, max) }, scrollIntoView: true });
      view.focus();
    },
    destroy() {
      view.destroy();
    },
  };
}
