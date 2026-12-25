import type { Metadata } from "next";
import { FileUser } from "lucide-react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { aiEnabled } from "@/features/ai/client";
import { InterviewTabs } from "@/features/interview/components/interview-tabs";
import { listJobs } from "@/features/jobs/service";
import { ResumeStart } from "@/features/resume/components/resume-start";
import { listResumes, listTalks } from "@/features/resume/service";
import { answered } from "@/features/resume/shared";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "简历深挖" };

export default async function ResumePage({ searchParams }: PageProps<"/interview/resume">) {
  const user = await requireUser();
  const sp = await searchParams;
  const ai = await aiEnabled(user.id);
  const { resumes, talks, jobs } = await withUser(user.id, async (tx) => ({ resumes: await listResumes(tx), talks: await listTalks(tx), jobs: await listJobs(tx) }));
  const open = jobs.filter((j) => j.stage !== "rejected" && j.stage !== "withdrawn").map((j) => ({ id: j.id, name: [j.company, j.role].filter(Boolean).join(" · ") }));
  return (
    <div>
      <PageHeader title="模拟面试" description="AI 面试官围绕你简历里的一段经历一层层追问：负责了什么、为什么这么做、数据怎么来的。结束后指出讲不清的地方，给出更好的答法。" />
      <InterviewTabs active="resume" />
      {ai ? (
        <ResumeStart resumes={resumes} jobs={open} jobId={typeof sp.job === "string" ? sp.job : ""} />
      ) : (
        <Alert tone="info" title="AI 未启用" actions={<Link href="/manage/ai/models" className={buttonClass("primary", "sm")}>去设置模型</Link>}>
          在「模型设置」中填入自己的模型密钥，或申请使用管理员共享模型，即可开始。
        </Alert>
      )}
      <section className="mt-10">
        <h2 className="mb-3 font-semibold">记录</h2>
        {talks.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-8 text-sm text-ink-3">
            <FileUser className="size-4" aria-hidden="true" />
            还没有简历深挖的记录。
          </p>
        ) : (
          <ul data-glide-list className="zl-tiles rounded-2xl border border-line bg-surface @5xl/page:grid-cols-2">
            {talks.map((t) => (
              <li key={t.id}>
                <Link href={`/interview/resume/${t.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
                  <Badge tone={t.status === "active" ? "warning" : "outline"}>{t.status === "active" ? `进行中 · 第 ${Math.max(1, t.turns.length)}/${t.depth} 问` : `回答 ${answered(t.turns)} 问`}</Badge>
                  <span className="text-xs text-ink-3">{new Date(t.createdAt).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", timeZone: "Asia/Shanghai" })}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
