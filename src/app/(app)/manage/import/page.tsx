import type { Metadata } from "next";
import { NavTabs } from "@/components/ui/nav-tabs";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { CsvImporter } from "@/features/import-export/components/csv-importer";
import { MarkdownImporter } from "@/features/import-export/components/markdown-importer";
import { MarkdownBatchImporter } from "@/features/import-export/components/markdown-batch-importer";
import { aiEnabled } from "@/features/ai/client";
import { DocumentImporter } from "@/features/import-export/components/document-importer";
import { ProblemImporter } from "@/features/import-export/components/problem-importer";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { NativeButton } from "@/features/miniprogram/components/native-button";
import { isMiniProgramRequest } from "@/features/miniprogram/server";

export const metadata: Metadata = { title: "导入" };

export default async function ImportPage({ searchParams }: PageProps<"/manage/import">) {
  const user = await requireUser();
  const raw = (await searchParams).type;
  const type = raw === "markdown" || raw === "batch" || raw === "problems" || raw === "document" ? raw : "csv";
  const miniProgram = await isMiniProgramRequest();
  const taxonomy =
    type !== "csv" ? await withUser(user.id, async (tx) => ({ topics: await listTopics(tx), tags: await listTags(tx) })) : null;
  return (
    <div>
      <Link href="/manage" className="mb-6 inline-flex h-10 items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        管理
      </Link>
      <PageHeader title="导入" description={type === "problems" ? "先预览，不会写入任何数据；确认后逐题导入，失败的可以单独重试。" : "预览不会写入任何数据；确认后所有内容在一个事务中提交，失败不会留下半套数据。"} />
      {miniProgram && type !== "problems" && type !== "document" && (
        // The web-view can rarely pick files; files people keep in WeChat are picked natively.
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-pine/20 bg-pine-soft/50 px-4 py-3 text-sm">
          <span className="text-ink-2">文件在微信聊天里？可以直接从聊天中选择并导入。</span>
          <NativeButton page="/pages/data/index" params={{ mode: type === "csv" ? "questions" : "knowledge" }} signIn size="sm" variant="primary">
            从微信聊天选择文件
          </NativeButton>
        </div>
      )}
      <NavTabs
        aria-label="导入类型"
        className="mb-8"
        tabs={[
          { href: "/manage/import", label: "CSV / Excel / Anki", short: "表格", active: type === "csv" },
          { href: "/manage/import?type=problems", label: "编程题题目包", short: "题目包", active: type === "problems" },
          { href: "/manage/import?type=document", label: "PDF / Word / 网页", short: "文档", active: type === "document" },
          { href: "/manage/import?type=markdown", label: "单篇 Markdown", short: "单篇", active: type === "markdown" },
          { href: "/manage/import?type=batch", label: "批量 / ZIP", short: "批量", active: type === "batch" },
        ]}
      />
      {type === "csv" ? (
        <CsvImporter />
      ) : type === "problems" ? (
        <ProblemImporter topics={taxonomy!.topics.map((t) => t.name)} tags={taxonomy!.tags.map((t) => t.name)} />
      ) : type === "document" ? (
        <DocumentImporter topics={taxonomy!.topics.map((t) => t.name)} tags={taxonomy!.tags.map((t) => t.name)} ai={await aiEnabled(user.id)} />
      ) : type === "markdown" ? (
        <MarkdownImporter topics={taxonomy!.topics.map((t) => t.name)} tags={taxonomy!.tags.map((t) => t.name)} />
      ) : (
        <MarkdownBatchImporter topics={taxonomy!.topics.map((t) => t.name)} tags={taxonomy!.tags.map((t) => t.name)} />
      )}
    </div>
  );
}
