import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { BackLink } from "@/components/ui/back-link";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { listAttachments } from "@/features/attachments/service";
import { AttachmentManager } from "@/features/attachments/components/attachment-manager";

export const metadata: Metadata = { title: "附件" };

export default async function AttachmentsPage() {
  const user = await requireUser();
  const data = await withUser(user.id, (tx) => listAttachments(tx));
  return (
    <div>
      <BackLink href="/manage">管理</BackLink>
      <PageHeader
        title="附件"
        description="编辑器中粘贴、拖入或上传的图片，以及模拟面试的录音。附件只对你自己可见，并包含在完整备份中。"
      />
      <AttachmentManager
        items={data.items.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() }))}
        used={data.used}
        quota={data.quota}
      />
    </div>
  );
}
