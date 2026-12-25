"use client";

import { ArrowRight, FileText, Globe, RotateCcw, Scissors } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { MarkdownEditor } from "@/components/forms/markdown-editor";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { ActionBar } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { handMaterial, MATERIAL_MAX } from "@/lib/ai-material";
import { LIMITS } from "@/lib/validation/limits";
import type { Converted } from "../document/html";
import { packParts, splitAt, splitLevels } from "../document/split";
import { MarkdownBatchImporter } from "./markdown-batch-importer";

const FILE_MAX = 50 * 1024 * 1024;
/** Longer documents start out cut at their headings. */
const WHOLE_MAX = 20_000;
type Stage = { kind: "idle" } | { kind: "working"; text: string } | { kind: "edit"; doc: Converted; from: string } | { kind: "import"; doc: Converted; from: string; files: File[] };

const isAddress = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

async function fetchPage(url: string): Promise<{ html: string; url: string }> {
  const res = await fetch("/api/import/webpage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { ok: boolean; data?: { html: string; url: string }; message?: string } | null;
  if (!json?.data) throw new Error(json?.message ?? "网络连接失败，请检查网络后重试。");
  return json.data;
}

async function convertFile(f: File, progress: (text: string) => void): Promise<Converted> {
  if (f.size > FILE_MAX) throw new Error("文件超过 50 MB，请先拆分。");
  if (/\.doc$/i.test(f.name)) throw new Error("旧的 .doc 格式读不了，请在 Word 或 WPS 里另存为 .docx。");
  if (/\.pdf$/i.test(f.name)) {
    const { pdfFileToMarkdown } = await import("../document/pdf");
    return pdfFileToMarkdown(new Uint8Array(await f.arrayBuffer()), f.name, (n, all) => progress(`正在读取第 ${n} / ${all} 页…`));
  }
  if (/\.docx$/i.test(f.name)) {
    const { docxToMarkdown } = await import("../document/docx");
    return docxToMarkdown(new Uint8Array(await f.arrayBuffer()), f.name);
  }
  if (/\.html?$/i.test(f.name)) {
    const [{ clipboardToMarkdown }, { decodeHtml }] = await Promise.all([import("../document/web"), import("../document/charset")]);
    return { ...clipboardToMarkdown(decodeHtml(new Uint8Array(await f.arrayBuffer()), "")), title: f.name.replace(/\.html?$/i, "") };
  }
  if (/\.(txt|md|markdown)$/i.test(f.name)) return { title: f.name.replace(/\.\w+$/, ""), markdown: (await f.text()).replace(/\r\n?/g, "\n").trim(), images: [], notes: [] };
  throw new Error("支持 PDF、Word（.docx）、网页（.html）和文本文件。");
}

/** 导入 → 文档 / 网页: a document becomes Markdown here, is looked over, and goes on to the batch preview or to the AI. */
export function DocumentImporter({ topics, tags, ai }: { topics: string[]; tags: string[]; ai: boolean }) {
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(from: string, working: string, convert: (progress: (text: string) => void) => Promise<Converted>) {
    setError(null);
    setStage({ kind: "working", text: working });
    try {
      const doc = await convert((t) => setStage({ kind: "working", text: t }));
      if (!doc.markdown.trim()) throw new Error("没有读到文字内容。");
      setStage({ kind: "edit", doc, from });
    } catch (err) {
      setStage({ kind: "idle" });
      setError(err instanceof Error ? err.message : "转换失败，请重试。");
    }
  }
  const onPage = (url: string) =>
    run(new URL(url).hostname, "正在读取网页…", async () => {
      const page = await fetchPage(url.trim());
      const { webPageToMarkdown } = await import("../document/web");
      return webPageToMarkdown(page.html, page.url);
    });
  const onHtml = (html: string) => run("粘贴的内容", "正在整理…", async () => (await import("../document/web")).clipboardToMarkdown(html));

  if (stage.kind === "import") return <MarkdownBatchImporter topics={topics} tags={tags} start={stage.files} onLeave={() => setStage({ kind: "edit", doc: stage.doc, from: stage.from })} />;
  if (stage.kind === "edit")
    return (
      <Review
        doc={stage.doc}
        ai={ai}
        onReset={() => {
          setText("");
          setStage({ kind: "idle" });
        }}
        onImport={(doc, files) => setStage({ kind: "import", doc, files, from: stage.from })}
        from={stage.from}
      />
    );

  const working = stage.kind === "working";
  const address = isAddress(text);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-6">
        <FileDrop accept=".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.html,.htm,.txt" disabled={working} onFile={(f) => void run(f.name, "正在读取…", (p) => convertFile(f, p))} hint="PDF、Word（.docx）、网页（.html）或文本 · 上限 50 MB · 在你的浏览器里转换，不上传原文件" />
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim() || working) return;
            if (address) void onPage(text.trim());
            else void run("粘贴的内容", "正在整理…", async () => ({ title: text.trim().split("\n")[0].replace(/^#+\s*/, "").slice(0, 60), markdown: text.trim(), images: [], notes: [] }));
          }}
        >
          <Field label="或者：网址，或直接粘贴内容" htmlFor="doc-text" hint="从网页、飞书、Notion、Word 里复制后粘贴，标题、列表、表格和代码都会保留">
            <Textarea
              id="doc-text"
              rows={3}
              value={text}
              showCount={false}
              disabled={working}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                const html = e.clipboardData.getData("text/html");
                const plain = e.clipboardData.getData("text/plain");
                // Rich text goes on at once; an address or plain text is put in the field.
                if (!html || isAddress(plain) || plain.trim().length < 20) return;
                e.preventDefault();
                void onHtml(html);
              }}
              placeholder="https://…"
            />
          </Field>
          <Button type="submit" variant={text.trim() ? "primary" : "secondary"} disabled={working || !text.trim()}>
            {address ? <Globe className="size-4" aria-hidden="true" /> : <FileText className="size-4" aria-hidden="true" />}
            {address ? "读取网页" : "继续"}
          </Button>
        </form>
        {working && (
          <p role="status" className="flex items-center gap-2 text-sm text-ink-3">
            <Spinner className="size-4" />
            {stage.text}
          </p>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      <aside className="h-fit rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed text-ink-3">
        <h2 className="font-semibold text-ink">会带过来什么</h2>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>Word：标题、列表、表格、链接、图片和公式。</li>
          <li>网页：正文、图片、代码和公式，去掉导航和广告；来源网址记在知识点上。需要登录的页面请复制粘贴。</li>
          <li>PDF：文字、标题、列表和代码；图片、表格线和公式带不过来。扫描件请用拍照录题。</li>
          <li>转换后可以先修改，再决定整篇存成一条，还是按标题拆成多条，或交给 AI 拆成题目。</li>
        </ul>
      </aside>
    </div>
  );
}

function Review({ doc: initial, from, ai, onReset, onImport }: { doc: Converted; from: string; ai: boolean; onReset: () => void; onImport: (doc: Converted, files: File[]) => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [markdown, setMarkdown] = useState(initial.markdown);
  const levels = useMemo(() => splitLevels(markdown), [markdown]);
  const [chosen, setLevel] = useState<number | null>(null);
  const fitting = levels.find((l) => l.parts <= LIMITS.markdownBatchMaxFiles)?.level ?? 0;
  const level = chosen !== null && (chosen === 0 || levels.some((l) => l.level === chosen)) ? chosen : initial.markdown.length > WHOLE_MAX ? fitting : 0;
  const parts = useMemo(() => splitAt(markdown, title.trim() || "未命名文档", level), [markdown, title, level]);
  const long = parts.filter((p) => p.markdown.length > LIMITS.markdownMax).length;
  const tooMany = parts.length > LIMITS.markdownBatchMaxFiles;
  const chars = markdown.length;

  return (
    <div className="space-y-6 pb-4">
      {initial.notes.map((n) => (
        <Alert key={n} tone="info">
          {n}。
        </Alert>
      ))}
      <Field label="标题" htmlFor="doc-title">
        <Input id="doc-title" value={title} maxLength={LIMITS.titleMax} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {levels.length > 0 && (
        <Field label="存成" htmlFor="doc-split">
          <Segmented
            id="doc-split"
            className="w-fit max-w-full"
            aria-label="存成几条知识点"
            value={String(level)}
            onChange={(v) => setLevel(Number(v))}
            options={[{ value: "0", label: "整篇一条" }, ...levels.map((l) => ({ value: String(l.level), label: `按${"一二三"[l.level - 1]}级标题拆成 ${l.parts} 条` }))]}
          />
        </Field>
      )}
      {level > 0 && (
        <ol className="flex flex-wrap gap-2 text-meta text-ink-2">
          {parts.slice(0, 12).map((p, i) => (
            <li key={i} className="max-w-full truncate rounded-lg border border-line bg-surface px-2.5 py-1">
              {p.title}
              <span className="tabular ml-1.5 text-ink-3">{p.markdown.length.toLocaleString()} 字</span>
            </li>
          ))}
          {parts.length > 12 && <li className="px-1 py-1 text-ink-3">等 {parts.length} 条</li>}
        </ol>
      )}
      <Field label="内容" htmlFor="doc-body" hint="转换结果，可以直接修改；下一步会再预览一次，确认后才保存">
        <MarkdownEditor id="doc-body" value={markdown} onChange={setMarkdown} rows={18} split images={false} maxLength={2_000_000} />
      </Field>
      {long > 0 && <Alert tone="warning">有 {long} 条超过 {LIMITS.markdownMax.toLocaleString()} 字符，存不下，请按更细的标题拆分或删减。</Alert>}
      {tooMany && <Alert tone="warning">一次最多 {LIMITS.markdownBatchMaxFiles} 条，请按更高一级的标题拆分。</Alert>}
      <ActionBar
        summary={
          <>
            <span className="tabular font-semibold text-ink">{chars.toLocaleString()}</span> 字符
            {initial.images.length > 0 && ` · ${initial.images.length} 张图片`}
          </>
        }
      >
        <Button variant="ghost" size="sm" onClick={onReset} aria-label="重新选择">
          <RotateCcw className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">重新选择</span>
        </Button>
        {ai && (
          <Button
            variant="secondary"
            onClick={() => {
              handMaterial(markdown);
              router.push("/manage/ai");
            }}
            title={chars > MATERIAL_MAX ? `一次最多 ${MATERIAL_MAX.toLocaleString()} 字，先取开头的部分` : undefined}
          >
            <Scissors className="size-4" aria-hidden="true" />
            AI 拆题
          </Button>
        )}
        <Button variant="primary" disabled={!markdown.trim() || long > 0 || tooMany || !parts.length} onClick={() => onImport({ ...initial, title, markdown }, [packParts(parts, initial, from)])}>
          预览 {parts.length} 条
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
      </ActionBar>
    </div>
  );
}
