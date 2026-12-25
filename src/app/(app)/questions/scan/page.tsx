import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { aiEnabled } from "@/features/ai/client";
import { ScanQuestions } from "@/features/ai/components/scan-questions";
import { listTopics } from "@/features/taxonomy/service";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "拍照录题" };

export default async function ScanPage() {
  const user = await requireUser();
  const ai = await aiEnabled(user.id);
  const topics = ai ? await withUser(user.id, listTopics) : [];
  return (
    <div>
      <BackLink href="/questions">题库</BackLink>
      <PageHeader title="拍照录题" description="拍下试卷、书页或截图，AI 识别成题目草稿；核对修改后才会加入题库。" />
      {ai ? (
        <ScanQuestions topics={topics.map((t) => t.name)} />
      ) : (
        <Alert tone="info" title="AI 未启用" actions={<Link href="/manage/ai/models" className={buttonClass("primary", "sm")}>去设置模型</Link>}>
          识别图片需要一个支持图片的模型：在「模型设置」中填入自己的模型密钥，或申请使用管理员共享模型。
        </Alert>
      )}
    </div>
  );
}
