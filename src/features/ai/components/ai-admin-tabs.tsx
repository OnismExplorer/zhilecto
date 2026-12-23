import { NavTabs } from "@/components/ui/nav-tabs";

/** The two pages of 后台 → AI 模型. */
export function AiAdminTabs({ active }: { active: "models" | "usage" }) {
  return (
    <div className="mb-6">
      <NavTabs
        aria-label="AI 模型"
        tabs={[
          { href: "/admin/ai", label: "模型与申请", active: active === "models" },
          { href: "/admin/ai/usage", label: "用量与限额", active: active === "usage" },
        ]}
      />
    </div>
  );
}
