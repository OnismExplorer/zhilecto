import { NavTabs } from "@/components/ui/nav-tabs";

/** The two kinds of mock interview. */
export function InterviewTabs({ active }: { active: "questions" | "resume" }) {
  return (
    <NavTabs
      aria-label="面试方式"
      className="mb-6"
      tabs={[
        { href: "/interview", label: "从题库抽题", short: "题库抽题", active: active === "questions" },
        { href: "/interview/resume", label: "简历深挖", active: active === "resume" },
      ]}
    />
  );
}
