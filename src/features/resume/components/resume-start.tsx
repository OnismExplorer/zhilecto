"use client";

import { ClipboardType, FileUser, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RadioCards, Segmented } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Select } from "@/components/ui/field";
import { Menu } from "@/components/ui/menu";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { deleteResumeAction, readResumeAction, startTalkAction } from "../actions";
import { DEPTHS, MAX_RESUMES, RESUME_MAX, type Resume } from "../shared";
import { ResumeDialog, type ResumeText } from "./resume-dialog";

const WHOLE = "whole";
const DEPTH_LABEL: Record<(typeof DEPTHS)[number], string> = { 5: "5 问", 8: "8 问", 12: "12 问" };

/** Choosing a résumé, one of its projects and a job, and starting; without a résumé, adding one. */
export function ResumeStart({ resumes, jobs, jobId }: { resumes: Resume[]; jobs: { id: string; name: string }[]; jobId: string }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [chosen, setChosen] = useState("");
  const [project, setProject] = useState("");
  const [job, setJob] = useState(jobs.some((j) => j.id === jobId) ? jobId : "");
  const [depth, setDepth] = useState("8");
  const [dialog, setDialog] = useState<ResumeText | null>(null);
  const [adding, setAdding] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, start] = useTransition();
  const [working, work] = useTransition();
  const resume = resumes.find((r) => r.id === chosen) ?? resumes[0];
  const options = resume ? [...resume.projects.map((p, i) => ({ value: String(i), label: p.name, description: p.summary })), { value: WHOLE, label: "整份简历", description: "从自我介绍开始，各个项目都会问到" }] : [];
  const picked = options.some((o) => o.value === project) ? project : (options[0]?.value ?? WHOLE);

  async function onFile(f: File) {
    setError(null);
    setReading("正在读取…");
    try {
      const { fileToMarkdown } = await import("@/features/import-export/document/file");
      const doc = await fileToMarkdown(f, setReading);
      if (!doc.markdown.trim()) throw new Error("没有读到文字。扫描件或图片版的简历，请复制文字后粘贴。");
      setDialog({ name: f.name.replace(/\.\w+$/, "").slice(0, 80), content: doc.markdown.replace(/!\[[^\]]*\]\([^)]*\)\n*/g, "").slice(0, RESUME_MAX), notes: doc.notes });
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取失败，请重试。");
    } finally {
      setReading(null);
    }
  }

  const editor = dialog && (
    <ResumeDialog
      resume={dialog}
      onClose={() => setDialog(null)}
      onSaved={(id) => {
        setDialog(null);
        setAdding(false);
        setChosen(id);
        setProject("");
      }}
    />
  );

  if (!resume || adding)
    return (
      <section className="space-y-4">
        <FileDrop
          accept=".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.md,.txt"
          disabled={!!reading}
          label="选择简历"
          icon={<FileUser className="size-5" aria-hidden="true" />}
          onFile={(f) => void onFile(f)}
          hint="PDF、Word（.docx）或文本 · 在你的浏览器里读取，不上传原文件"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => setDialog({ name: "我的简历", content: "" })}>
            <ClipboardType className="size-4" aria-hidden="true" />
            粘贴文字
          </Button>
          {adding && (
            <Button variant="ghost" onClick={() => setAdding(false)}>
              返回
            </Button>
          )}
          {reading && (
            <p role="status" className="flex items-center gap-2 text-sm text-ink-3">
              <Spinner className="size-4" />
              {reading}
            </p>
          )}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        {editor}
      </section>
    );

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="zl-section-title font-semibold">开始一场</h2>
        <Button size="sm" variant="ghost" disabled={resumes.length >= MAX_RESUMES} title={resumes.length >= MAX_RESUMES ? `最多保存 ${MAX_RESUMES} 份` : undefined} onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden="true" />
          添加简历
        </Button>
      </div>
      <div className="mt-4 space-y-5">
        <Field label="简历" htmlFor="resume-pick">
          <div className="flex max-w-xl items-center gap-1">
            <div className="min-w-0 flex-1">
              <Select
                id="resume-pick"
                value={resume.id}
                onChange={(e) => {
                  setChosen(e.target.value);
                  setProject("");
                }}
              >
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </div>
            <Menu
              label="简历的操作"
              items={[
                { label: "编辑", icon: <Pencil />, onSelect: () => setDialog({ id: resume.id, name: resume.name, content: resume.content }) },
                {
                  label: "重新识别项目",
                  icon: <RefreshCw />,
                  onSelect: () =>
                    work(async () => {
                      const res = await callAction(() => readResumeAction(resume.id));
                      const problem = res.ok ? res.data.problem : res.message;
                      toast(problem ? { tone: "error", title: "没能识别项目", description: problem } : { tone: "success", title: res.ok && res.data.projects ? `找到 ${res.data.projects} 个项目` : "没有找到项目" });
                    }),
                },
                {
                  label: "删除",
                  icon: <Trash2 />,
                  tone: "danger",
                  onSelect: async () => {
                    if (!(await confirm({ title: `删除「${resume.name}」？`, description: "已经结束的面试记录会保留。", confirmText: "删除", tone: "danger" }))) return;
                    work(async () => {
                      const res = await callAction(() => deleteResumeAction(resume.id));
                      if (!res.ok) toast({ tone: "error", title: res.message });
                    });
                  },
                },
              ]}
            />
          </div>
        </Field>
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink-2">
            深挖哪一段
            {working && <Spinner className="size-3.5" />}
          </p>
          <RadioCards aria-label="深挖哪一段" columns={2} value={picked} onChange={setProject} options={options} />
          {resume.projects.length === 0 && <p className="mt-2 text-xs text-ink-3">还没有识别出项目，可以在「⋯」里重新识别，或直接深挖整份简历。</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="针对的岗位" htmlFor="resume-job" hint={jobs.length ? "会优先问和岗位要求有关的部分" : "在「求职进度」里添加投递后，可以针对岗位来问"}>
            <Select id="resume-job" clearable value={job} disabled={!jobs.length} onChange={(e) => setJob(e.target.value)}>
              <option value="">不限岗位</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="问多少" htmlFor="resume-depth" hint="随时可以提前结束">
            <Segmented id="resume-depth" aria-label="问多少" grid="grid-cols-3" value={depth} onChange={setDepth} options={DEPTHS.map((d) => ({ value: String(d), label: DEPTH_LABEL[d] }))} />
          </Field>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button
            variant="primary"
            loading={starting}
            disabled={working}
            onClick={() =>
              start(async () => {
                setError(null);
                const res = await callAction(() => startTalkAction({ resumeId: resume.id, project: picked === WHOLE ? null : Number(picked), jobId: job || null, depth: Number(depth) }));
                if (res.ok) router.push(`/interview/resume/${res.data.id}`);
                else setError(res.message);
              })
            }
          >
            开始深挖
          </Button>
          <p className="text-xs text-ink-3">开始后，选中的这段经历和你的回答会发给模型服务；手机号、邮箱和证件号先遮住。</p>
        </div>
      </div>
      {editor}
    </section>
  );
}
