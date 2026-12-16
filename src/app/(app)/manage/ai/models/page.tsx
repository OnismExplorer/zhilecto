import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { modelSettingsView } from "@/features/ai/model-settings";
import { ModelSettings } from "@/features/ai/components/model-settings";

export const metadata: Metadata = { title: "AI 模型" };

/** Which model the AI features use for this account: your own key, or the shared one once approved. */
export default async function AiModelsPage() {
  const user = await requireUser();
  const view = await modelSettingsView(user.id);
  return (
    <div className="mx-auto max-w-2xl">
      <BackLink href="/manage/ai">AI 助手</BackLink>
      <PageHeader title="AI 模型" description="使用自己的模型密钥，或申请使用管理员共享的模型。只对你的账号生效。" />
      <ModelSettings view={view} />
      {view.admin && (
        <p className="mt-6 text-sm text-ink-3">
          共享模型的配置与使用申请在
          <Link href="/admin/ai" className="mx-1 text-pine hover:underline">
            后台 · AI 模型
          </Link>
          中处理。
        </p>
      )}
    </div>
  );
}
