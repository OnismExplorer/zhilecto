"use client";

import { Download, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { LIMITS } from "@/lib/validation/limits";
import { KnowledgeForm } from "@/features/knowledge/components/knowledge-form";
import { EMPTY_KNOWLEDGE, type KnowledgeFormValues } from "@/features/knowledge/form-values";
import { checkKnowledgeTitleAction } from "../actions";
import { parseMarkdownKnowledge } from "../markdown";

export function MarkdownImporter({ topics, tags }: { topics: string[]; tags: string[] }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; values: KnowledgeFormValues; titleFromFile: boolean; dupes: { id: string; title: string }[]; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(f: File) {
    setError(null);
    if (!/\.(md|markdown)$/i.test(f.name)) {
      setError("请选择 .md 文件。");
      return;
    }
    if (f.size > LIMITS.markdownImportMaxBytes) {
      setError("单个 Markdown 文件上限 1 MB。");
      return;
    }
    const parsed = parseMarkdownKnowledge(f.name, await f.text());
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    if (!parsed.bodyMd.trim()) {
      setError("文件除标题外没有正文内容。");
      return;
    }
    if (parsed.bodyMd.length > LIMITS.markdownMax) {
      setError(`正文超过 ${LIMITS.markdownMax.toLocaleString()} 字符，请拆分。`);
      return;
    }
    const dup = await callAction(() => checkKnowledgeTitleAction(parsed.title));
    setFile({
      name: f.name,
      titleFromFile: parsed.titleFromFile,
      dupes: dup.ok ? dup.data : [],
      key: crypto.randomUUID(),
      values: { ...EMPTY_KNOWLEDGE, title: parsed.title, summary: parsed.summary, bodyMd: parsed.bodyMd, topic: parsed.topic, tags: parsed.tags, sourceUrl: parsed.sourceUrl ?? "" },
    });
  }

  if (!file) {
    return (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <FileDrop accept=".md,.markdown,text/markdown" onFile={onFile} hint="一次一个 .md 文件，对应一条知识点 · 上限 1 MB" />
          {error && <Alert tone="error">{error}</Alert>}
        </div>
        <aside className="rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed text-ink-3">
          <h2 className="font-semibold text-ink">规则</h2>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>首个一级标题作为知识点标题；没有时使用文件名。</li>
            <li>文件开头的 YAML 元数据 topic、tags 会自动填入专题与标签，source（网址）填入来源链接，预览时可修改。</li>
            <li>元数据不进入正文；没有元数据时仍按原规则导入。</li>
            <li>相同标题只提示疑似重复，不会覆盖。</li>
          </ul>
          <a href="/templates/zhilecto-knowledge-template.md" download className={buttonClass("secondary", "sm", "mt-4")}>
            <Download className="size-4" aria-hidden="true" />
            下载 Markdown 模板
          </a>
        </aside>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-3">
          预览「{file.name}」— 确认无误后保存。{file.titleFromFile && "文件中没有一级标题，已使用文件名作为标题。"}
        </p>
        <Button variant="ghost" size="sm" onClick={() => setFile(null)}>
          <RotateCcw className="size-4" aria-hidden="true" />
          重新选择
        </Button>
      </div>
      {file.dupes.length > 0 && (
        <Alert tone="warning" title="疑似重复：已有同名知识点">
          {file.dupes.map((d) => d.title).join("、")}。保存会新建一条，不会覆盖已有内容。
        </Alert>
      )}
      <KnowledgeForm
        key={file.key}
        mode="create"
        draftScope={`knowledge:import:${file.key}`}
        initial={file.values}
        topics={topics}
        tags={tags}
        onCreated={(id) => router.push(`/knowledge/${id}?created=1`)}
      />
    </div>
  );
}
