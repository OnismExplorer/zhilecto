import type { Metadata } from "next";
import { ArrowLeft, FileJson, FileSpreadsheet, FolderArchive } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { BACKUP_EXCLUSIONS, isAccountEmpty } from "@/features/import-export/backup-service";
import { RestorePanel } from "@/features/import-export/components/restore-panel";
import { NativeButton } from "@/features/miniprogram/components/native-button";
import { isMiniProgramRequest } from "@/features/miniprogram/server";

export const metadata: Metadata = { title: "备份与导出" };

const EXPORTS = [
  {
    href: "/api/backup",
    icon: FileJson,
    title: "完整备份（ZIP）",
    desc: "内容、关联、自评与复习记录、知识卡片、学习计划、模拟面试、偏好，以及全部图片与录音附件。",
    primary: true,
  },
  { href: "/api/export/questions?format=xlsx", icon: FileSpreadsheet, title: "题目 Excel", desc: "沿用导入模板的列，可直接再导入。不含学习状态。" },
  { href: "/api/export/questions", icon: FileSpreadsheet, title: "题目 CSV", desc: "同上，CSV 格式（UTF-8）。不是无损备份。" },
  { href: "/api/export/knowledge", icon: FolderArchive, title: "知识 Markdown（ZIP）", desc: "每条知识点一个 .md 文件，按专题分文件夹。" },
];

export default async function BackupPage() {
  const user = await requireUser();
  const [empty, miniProgram] = await Promise.all([withUser(user.id, (tx) => isAccountEmpty(tx)), isMiniProgramRequest()]);
  if (miniProgram) return <MiniProgramBackup />;
  return (
    <div>
      <Link href="/manage" className="mb-6 inline-flex h-10 items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        管理
      </Link>
      <PageHeader title="备份与导出" description="数据属于你自己。定期下载完整备份，迁移或换设备时可以完整恢复。" />

      <section>
        <h2 className="mb-3 font-semibold">导出</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {EXPORTS.map(({ href, icon: Icon, title, desc, primary }) => (
            <a
              key={href}
              href={href}
              download
              className={`zl-breathe group flex flex-col rounded-2xl border p-5 ${primary ? "border-pine/20 bg-pine-soft/50" : "border-line bg-surface"}`}
            >
              <Icon className="size-5 text-pine" aria-hidden="true" />
              <span className="mt-3 font-semibold">{title}</span>
              <span className="mt-1 text-sm leading-relaxed text-ink-3">{desc}</span>
              <span className="mt-4 text-sm font-medium text-pine">下载 →</span>
            </a>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-line bg-surface p-4 text-sm text-ink-3">
          <span className="font-medium text-ink-2">备份不包含：</span>
          {BACKUP_EXCLUSIONS.join("；")}。需要只含文本的 JSON？
          <a href="/api/backup?format=json" download className="text-pine hover:underline">
            下载 JSON（不含附件文件）
          </a>
          。
        </div>
      </section>

      <section className="mt-12">
        <h2 className="mb-1 font-semibold">从备份恢复</h2>
        <p className="mb-4 text-sm text-ink-3">
          {empty ? "当前账号为空：备份将完整恢复，并逐表核对数量。" : "当前账号已有内容：备份会合并进来，不会清空或改动你没有选择覆盖的内容。"}
        </p>
        <RestorePanel accountEmpty={empty} />
      </section>
    </div>
  );
}

/**
 * Inside the mini program the web-view cannot download or pick files: the native page sends each
 * export to a WeChat chat and restores a backup chosen from one.
 */
function MiniProgramBackup() {
  return (
    <div>
      <Link href="/manage" className="mb-6 inline-flex h-10 items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        管理
      </Link>
      <PageHeader title="备份与导出" description="数据属于你自己。在微信里，导出的文件会发送到你选择的聊天，恢复时从聊天中选择备份文件。" />
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="flex flex-col rounded-2xl border border-pine/20 bg-pine-soft/50 p-5">
          <FileJson className="size-5 text-pine" aria-hidden="true" />
          <h2 className="mt-3 font-semibold">导出与备份</h2>
          <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-3">完整备份 ZIP、题目 Excel / CSV、知识 Markdown，以及导入模板。</p>
          <NativeButton page="/pages/data/index" params={{ section: "export" }} signIn variant="primary" className="mt-4 self-start">
            发送文件到微信
          </NativeButton>
        </section>
        <section className="flex flex-col rounded-2xl border border-line bg-surface p-5">
          <FolderArchive className="size-5 text-pine" aria-hidden="true" />
          <h2 className="mt-3 font-semibold">从备份恢复</h2>
          <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-3">选择知拾导出的 ZIP 或 JSON 备份，预览核对后再写入。</p>
          <NativeButton page="/pages/data/index" params={{ mode: "restore" }} signIn className="mt-4 self-start">
            从微信聊天选择备份
          </NativeButton>
        </section>
      </div>
      <p className="mt-4 rounded-2xl border border-line bg-surface p-4 text-sm text-ink-3">
        <span className="font-medium text-ink-2">备份不包含：</span>
        {BACKUP_EXCLUSIONS.join("；")}。
      </p>
    </div>
  );
}
