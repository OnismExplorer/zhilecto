import { BackLink } from "@/components/ui/back-link";
import { PageHeader } from "@/components/ui/page-header";
import { SectionTabs } from "@/components/ui/section-tabs";

/** 设置, split by concern: how you study, how the app looks on this device, your account. */
export default function SettingsLayout({ children }: LayoutProps<"/manage/settings">) {
  return (
    <div className="mx-auto max-w-2xl @5xl/page:max-w-none">
      <BackLink href="/manage">管理</BackLink>
      <PageHeader title="设置" />
      <SectionTabs
        label="设置分类"
        tabs={[
          { href: "/manage/settings", label: "学习" },
          { href: "/manage/settings/appearance", label: "外观与阅读" },
          { href: "/manage/settings/account", label: "账号与安全" },
        ]}
      />
      {children}
    </div>
  );
}
