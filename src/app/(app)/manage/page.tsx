import type { Metadata } from "next";
import { ArrowRight, CopyCheck, DatabaseBackup, FileUp, FolderTree, Images, Inbox, Palette, ServerCog, Settings2, Sparkles, Tags, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { withAdmin, withUser } from "@/lib/db";
import { consoleAccess } from "@/features/admin/actor";
import { pendingCount } from "@/features/contributions/service";
import { listTags, listTopics } from "@/features/taxonomy/service";

export const metadata: Metadata = { title: "管理" };

const taxonomyGroup = (topics: number, tags: number) => ({
  title: "分类",
  entries: [
    { href: "/manage/topics", icon: FolderTree, title: `专题 · ${topics}`, desc: "按领域组织题目和知识点；设置颜色和说明，查看每个专题的题目、知识点与掌握情况。" },
    { href: "/manage/tags", icon: Tags, title: `标签 · ${tags}`, desc: "编辑内容时自动创建的标签：设置颜色和说明，合并重复的标签，跳转到对应的题目与知识点。" },
  ],
});

const GROUPS = [
  {
    title: "资料",
    entries: [
      { href: "/manage/import", icon: FileUp, title: "导入", desc: "CSV / Excel / Anki 题库、Polygon / Hydro 编程题题目包，单篇或批量 Markdown（含图片 ZIP），先预览再确认。" },
      { href: "/manage/backup", icon: DatabaseBackup, title: "备份与导出", desc: "含附件的完整备份，恢复到空账号或合并；Excel、CSV、Markdown 导出。" },
      { href: "/manage/duplicates", icon: CopyCheck, title: "重复题检查", desc: "找出问法相近的题目，对照后合并成一道，复习记录、笔记和标签都会保留。" },
      { href: "/manage/trash", icon: Trash2, title: "回收站", desc: "删除的题目和知识点保留 30 天，可以原样恢复，也可以立即彻底删除。" },
      { href: "/manage/attachments", icon: Images, title: "附件", desc: "图片与录音、空间用量，外链图片转存。" },
    ],
  },
  {
    title: "偏好",
    entries: [
      { href: "/manage/settings", icon: Settings2, title: "学习设置", desc: "每日目标与新题、时区、提醒和复习算法。" },
      { href: "/manage/settings/appearance", icon: Palette, title: "外观与阅读", desc: "主题、字号与行距，只对这台设备生效。" },
      { href: "/manage/settings/account", icon: UserRound, title: "账号与安全", desc: "名称、密码、GitHub 绑定，退出与删除账号。" },
      { href: "/manage/ai/models", icon: Sparkles, title: "AI 模型", desc: "使用自己的模型密钥，或申请管理员共享的模型。" },
    ],
  },
];

export default async function ManagePage() {
  const user = await requireUser();
  const { topics, tags } = await withUser(user.id, async (tx) => ({ topics: await listTopics(tx), tags: await listTags(tx) }));
  // Administrators also review contributions to the official banks.
  // Any console role sees the way into the site console; reviewers also see the queue.
  const admin = await withAdmin(async (tx) => {
    const access = await consoleAccess(tx, user.id);
    if (!access) return null;
    return { review: access.permissions.includes("contributions.review") ? await pendingCount(tx) : null };
  });
  const groups = [
    taxonomyGroup(topics.length, tags.length),
    ...GROUPS,
    ...(admin
      ? [
          {
            title: "站点后台",
            entries: [
              { href: "/admin", icon: ServerCog, title: "站点后台", desc: "管理整个站点（用户、邀请、公告、设置与日志），不是你自己的题库。" },
              ...(admin.review !== null
                ? [{ href: "/admin/contributions", icon: Inbox, title: admin.review ? `投稿审核 · ${admin.review} 条待审` : "投稿审核", desc: "审核用户投稿到官方题库的题目，收录后为投稿人发放积分。" }]
                : []),
            ],
          },
        ]
      : []),
  ];
  return (
    <div>
      <PageHeader title="管理" description="整理分类、迁移资料与调整偏好。" />
      {/* Groups stack on narrow screens; on wide ones they pack into two columns (a short group
          beside a long one), each group's cards one or two abreast as the column allows. */}
      <div className="zl-masonry zl-cascade">
        {groups.map((g) => (
          <section key={g.title} className="mb-8!">
            <h2 className="mb-3 text-sm font-medium text-ink-3">{g.title}</h2>
            <div className="grid gap-3 sm:grid-cols-2 @5xl/page:grid-cols-1 @7xl/page:grid-cols-2">
              {g.entries.map(({ href, icon: Icon, title, desc }) => (
                <Link
                  key={href}
                  href={href}
                  className="zl-breathe group flex items-start gap-4 rounded-2xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] hover:border-line-strong"
                >
                  <span className="zl-pebble flex size-10 shrink-0 items-center justify-center rounded-xl">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 font-semibold">
                      {title}
                      <ArrowRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                    <span className="mt-1 block text-sm leading-relaxed text-ink-3">{desc}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>

    </div>
  );
}
