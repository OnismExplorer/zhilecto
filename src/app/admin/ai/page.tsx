import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdminPage } from "@/features/admin/guard";
import { modelSettingsView } from "@/features/ai/model-settings";
import { AiAdminTabs } from "@/features/ai/components/ai-admin-tabs";
import { SharedModelAdmin } from "@/features/ai/components/model-settings";

export const metadata: Metadata = { title: "AI 模型" };

export default async function AdminAiPage() {
  const admin = await requireAdminPage("ai.manage");
  const view = await modelSettingsView(admin.id);
  return (
    <div className="max-w-3xl">
      <PageHeader title="共享 AI 模型" description="站点提供给用户的 AI 模型，以及用户的使用申请。审批结果会通知申请人。" />
      <AiAdminTabs active="models" />
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <SharedModelAdmin view={view} />
      </section>
    </div>
  );
}
