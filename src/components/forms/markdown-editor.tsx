"use client";

import { clsx } from "clsx";
import { CharCount } from "@/components/ui/field";
import { LIMITS } from "@/lib/validation/limits";
import { ImagePlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePresence } from "@/lib/motion/presence";
import { Portal, useAnchoredPosition } from "@/components/ui/overlay";
import { Markdown } from "@/components/markdown";
import { Spinner } from "@/components/ui/spinner";

/** Uploads an image to the account's attachments; returns the Markdown to insert. */
async function uploadImage(file: File): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  let res: Response;
  try {
    res = await fetch("/api/attachments", { method: "POST", body });
  } catch {
    throw new Error("网络连接失败，图片没有上传。");
  }
  const data = (await res.json().catch(() => ({}))) as { markdown?: string; message?: string };
  if (!res.ok || !data.markdown) throw new Error(data.message ?? "图片上传失败。");
  return data.markdown;
}

/** Markdown textarea with a write / preview toggle (side by side on wide screens when `split`). */
export function MarkdownEditor({
  id,
  value,
  onChange,
  placeholder,
  rows = 8,
  invalid,
  split = false,
  maxLength = LIMITS.markdownMax,
  images = true,
  linkSearch,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  invalid?: boolean;
  split?: boolean;
  maxLength?: number;
  /** Allow pasting, dropping and picking images (stored as private attachments). */
  images?: boolean;
  /** Enables "[[" to link another knowledge item: returns matches for the typed text. */
  linkSearch?: (q: string) => Promise<{ id: string; title: string }[]>;
}) {
  const [tab, setTab] = useState<"write" | "preview">("write");
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [wiki, setWiki] = useState<{ start: number; query: string } | null>(null);
  const [wikiHits, setWikiHits] = useState<{ id: string; title: string }[]>([]);
  const [wikiActive, setWikiActive] = useState(0);
  const wikiPanel = useRef<HTMLDivElement>(null);
  const showWiki = !!wiki && wikiHits.length > 0;
  const { mounted: wikiMounted, state: wikiState } = usePresence(showWiki, 120);
  useAnchoredPosition(area, wikiPanel, wikiMounted, { placement: "bottom-start" });
  useEffect(() => {
    if (!wiki || !linkSearch) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const hits = await linkSearch(wiki.query).catch(() => []);
      if (!cancelled) {
        setWikiHits(hits.slice(0, 8));
        setWikiActive(0);
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [wiki, linkSearch]);
  const detectWiki = (text: string, caret: number) => {
    if (!linkSearch) return;
    const m = /\[\[([^[\]\n]{0,30})$/.exec(text.slice(0, caret));
    setWiki(m ? { start: caret - m[0].length, query: m[1] } : null);
  };
  const pickWiki = (hit: { id: string; title: string }) => {
    const el = area.current;
    if (!el || !wiki) return;
    const caret = el.selectionStart;
    const link = `[${hit.title}](/knowledge/${hit.id})`;
    onChange(value.slice(0, wiki.start) + link + value.slice(caret));
    setWiki(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(wiki.start + link.length, wiki.start + link.length);
    });
  };

  const insertImages = async (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith("image/"));
    if (!list.length) return;
    setUploadError(null);
    const el = area.current;
    const at = el ? el.selectionStart : value.length;
    setUploading((n) => n + list.length);
    const parts: string[] = [];
    for (const f of list) {
      try {
        parts.push(await uploadImage(f));
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : "图片上传失败。");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (!parts.length) return;
    const current = el?.value ?? value;
    const before = current.slice(0, at);
    const insert = `${before && !before.endsWith("\n") ? "\n" : ""}${parts.join("\n")}\n`;
    onChange(before + insert + current.slice(at));
  };
  return (
    <div className="zl-field overflow-hidden rounded-xl" aria-invalid={invalid || undefined}>
      <div className={clsx("flex items-center justify-between border-b border-line bg-surface-2 px-2", split && "lg:hidden")}>
        <div className="flex" role="tablist">
          {(["write", "preview"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={clsx(
                "h-10 px-3 text-meta font-medium transition-colors",
                tab === t ? "text-ink shadow-[inset_0_-2px_0_var(--pine)]" : "text-ink-3 hover:text-ink",
              )}
            >
              {t === "write" ? "编辑" : "预览"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 pr-1">
          {images && (
            <>
              <button
                type="button"
                onClick={() => picker.current?.click()}
                className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-3 hover:bg-wash-2 hover:text-ink"
                aria-label="插入图片"
              >
                {uploading ? <Spinner className="size-3.5" /> : <ImagePlus className="size-4" aria-hidden="true" />}
                <span className="hidden sm:inline">{uploading ? "上传中…" : "图片"}</span>
              </button>
              <input
                ref={picker}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
                multiple
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  void insertImages([...(e.target.files ?? [])]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <span className="pr-1 text-2xs text-ink-3">支持 Markdown</span>
        </div>
      </div>
      <div className={clsx(split && "lg:grid lg:grid-cols-2 lg:divide-x lg:divide-line")}>
        <div className={clsx("relative", tab === "preview" && (split ? "hidden lg:block" : "hidden"))}>
        <textarea
          ref={area}
          id={id}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            detectWiki(e.target.value, e.target.selectionStart);
          }}
          onKeyDown={(e) => {
            if (!showWiki) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setWikiActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + wikiHits.length) % wikiHits.length);
            } else if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pickWiki(wikiHits[wikiActive]);
            } else if (e.key === "Escape") setWiki(null);
          }}
          onBlur={() => setTimeout(() => setWiki(null), 150)}
          aria-autocomplete={linkSearch ? "list" : undefined}
          onPaste={(e) => {
            const files = images ? [...e.clipboardData.files] : [];
            if (files.some((f) => f.type.startsWith("image/"))) {
              e.preventDefault();
              void insertImages(files);
            }
          }}
          onDrop={(e) => {
            const files = images ? [...e.dataTransfer.files] : [];
            if (files.some((f) => f.type.startsWith("image/"))) {
              e.preventDefault();
              void insertImages(files);
            }
          }}
          placeholder={placeholder}
          rows={rows}
          maxLength={maxLength}
          spellCheck={false}
          // Grows with the text up to 70% of the screen, then scrolls; no hand-resizing.
          style={{ minHeight: `calc(${rows} * 1.625em + 2.75rem)` }}
          className="block max-h-[70vh] w-full resize-none overflow-y-auto bg-transparent px-3.5 pt-3 pb-8 font-mono text-sm leading-relaxed text-ink outline-none [field-sizing:content] placeholder:text-ink-3"
        />
        <CharCount length={value.length} max={maxLength} className="absolute right-2.5 bottom-2" />
        </div>
        <div
          className={clsx(
            "min-h-32 overflow-auto px-4 py-3",
            tab === "write" && (split ? "hidden lg:block" : "hidden"),
            split && "lg:max-h-[70vh]",
          )}
        >
          {value.trim() ? <Markdown>{value}</Markdown> : <p className="text-sm text-ink-3">没有可预览的内容</p>}
        </div>
      </div>
      {wikiMounted && (
        <Portal>
          <div ref={wikiPanel} data-state={wikiState} role="listbox" aria-label="链接知识点" className="zl-overlay fixed z-[80] w-72 rounded-2xl border border-line bg-surface/95 p-1.5 shadow-float backdrop-blur-md">
            <div className="px-2.5 pt-1 pb-1.5 text-2xs text-ink-3">链接到知识点 · Enter 插入</div>
            {wikiHits.map((h, i) => (
              <button
                key={h.id}
                type="button"
                role="option"
                aria-selected={i === wikiActive}
                onPointerMove={() => setWikiActive(i)}
                onPointerDown={(e) => {
                  e.preventDefault();
                  pickWiki(h);
                }}
                className={clsx("block w-full truncate rounded-xl px-2.5 py-2 text-left text-sm", i === wikiActive ? "bg-pine-soft text-ink" : "text-ink-2")}
              >
                {h.title}
              </button>
            ))}
          </div>
        </Portal>
      )}
      {uploadError && (
        <p role="alert" className="border-t border-line bg-again-soft px-3 py-2 text-meta text-again">
          {uploadError}
        </p>
      )}
    </div>
  );
}
