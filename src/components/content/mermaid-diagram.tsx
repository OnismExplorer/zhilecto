"use client";

import { Maximize2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { useThemeKey } from "@/lib/use-theme-key";

/** Longer sources would hold the page up while they are laid out. */
const MAX_SOURCE = 20_000;
let count = 0;
/** One at a time: Mermaid keeps its settings for the page, not for each drawing. */
let queue: Promise<unknown> = Promise.resolve();

async function draw(source: string): Promise<string> {
  const { default: mermaid } = await import("mermaid");
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: "base",
    fontFamily: getComputedStyle(document.body).fontFamily,
    themeVariables: {
      darkMode: css.colorScheme.includes("dark"),
      fontSize: "15px",
      background: v("--surface"),
      primaryColor: v("--pine-soft"),
      primaryTextColor: v("--ink"),
      primaryBorderColor: v("--jade"),
      secondaryColor: v("--sun-soft"),
      secondaryTextColor: v("--ink"),
      secondaryBorderColor: v("--sun"),
      tertiaryColor: v("--surface-2"),
      tertiaryTextColor: v("--ink"),
      tertiaryBorderColor: v("--line-strong"),
      lineColor: v("--ink-3"),
      textColor: v("--ink"),
      noteBkgColor: v("--sun-soft"),
      noteTextColor: v("--ink"),
      noteBorderColor: v("--sun"),
      edgeLabelBackground: v("--surface"),
    },
  });
  const { svg } = await mermaid.render(`zl-diagram-${++count}`, source);
  // It shrinks to fit, but not until its words are too small to read: from there on it scrolls.
  return svg.replace(/max-width:\s*([\d.]+)px;/, (css, width: string) => `${css}min-width:${Math.round(Number(width) * 0.72)}px;`);
}

/** A ```mermaid block as a drawing in the colours of the theme; its source when it cannot be drawn. */
export function MermaidDiagram({ source }: { source: string }) {
  const theme = useThemeKey();
  const [drawn, setDrawn] = useState<{ source: string; svg?: string; error?: string } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let stale = false;
    // Waits for a pause in the typing (the editor's preview draws the same block over and over).
    const timer = setTimeout(() => {
      const job = source.length > MAX_SOURCE ? Promise.reject(new Error("图太大了")) : (queue = queue.catch(() => {}).then(() => (stale ? "" : draw(source)))) as Promise<string>;
      job.then(
        (svg) => !stale && setDrawn({ source, svg }),
        (err: unknown) => !stale && setDrawn({ source, error: err instanceof Error ? err.message.split("\n")[0] : "语法有误" }),
      );
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [source, theme]);

  if (drawn?.svg)
    return (
      <figure className="zl-diagram group relative pt-14! pointer-fine:pt-4!">
        <div role="img" aria-label="流程图" className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: drawn.svg }} />
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="放大查看流程图"
          title="放大查看"
          className="absolute top-2 right-2 grid size-9 place-items-center rounded-lg border border-line bg-surface/90 text-ink-3 transition-[color,opacity] hover:text-ink focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
        >
          <Maximize2 className="size-4" aria-hidden="true" />
        </button>
        <Dialog open={open} onClose={() => setOpen(false)} title="流程图" size="lg">
          <div className="zl-diagram-full overflow-auto" dangerouslySetInnerHTML={{ __html: drawn.svg.replaceAll(/zl-diagram-\d+/g, (id) => `${id}-full`) }} />
        </Dialog>
      </figure>
    );
  return (
    <>
      <pre>
        <code>{source}</code>
      </pre>
      {drawn?.error && drawn.source === source && (
        <p role="note" className="text-meta text-ink-3">
          这张图没能画出来，先显示源码：{drawn.error}
        </p>
      )}
    </>
  );
}
