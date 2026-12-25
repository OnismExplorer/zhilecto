"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SuggestInput } from "@/components/ui/combobox";
import { DateField } from "@/components/ui/date-field";
import { Dialog } from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { createJobAction, updateJobAction } from "../actions";
import { STAGE_LABEL, STAGES, type Job, type Stage } from "../stages";

/** 添加 / 编辑投递: the company and stage first; what is only sometimes known is folded away. */
export function JobDialog({ job, stage = "applied", companies = [], onClose }: { job?: Job; stage?: Stage; companies?: string[]; onClose: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({
    company: job?.company ?? "",
    role: job?.role ?? "",
    stage: job?.stage ?? stage,
    appliedOn: job?.appliedOn ?? "",
    link: job?.link ?? "",
    place: job?.place ?? "",
    salary: job?.salary ?? "",
    jd: job?.jd ?? "",
    notes: job?.notes ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (next: Partial<typeof v>) => setV((x) => ({ ...x, ...next }));

  const save = () =>
    start(async () => {
      setErrors({});
      setMessage(null);
      const res = await callAction<unknown>(() => (job ? updateJobAction(job.id, job.version, v) : createJobAction(v)));
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return setMessage(res.message);
      }
      toast({ tone: "success", title: job ? "已保存" : `已添加「${v.company.trim()}」` });
      onClose();
    });

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!pending}
      title={job ? "编辑投递" : "添加投递"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button variant="primary" loading={pending} disabled={!v.company.trim()} onClick={save}>
            {job ? "保存" : "添加"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="公司" htmlFor="job-company" required error={errors.company}>
            <SuggestInput id="job-company" value={v.company} maxLength={80} suggestions={companies} placeholder="例如：字节跳动" onChange={(company) => set({ company })} />
          </Field>
          <Field label="岗位" htmlFor="job-role" error={errors.role}>
            <Input id="job-role" value={v.role} maxLength={80} placeholder="例如：前端开发工程师" onChange={(e) => set({ role: e.target.value })} />
          </Field>
          <Field label="进度" htmlFor="job-stage">
            <Select id="job-stage" value={v.stage} onChange={(e) => set({ stage: e.target.value as Stage })}>
              {STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="投递日期" htmlFor="job-date" error={errors.appliedOn}>
            <DateField id="job-date" value={v.appliedOn} prefer="past" placeholder={v.stage === "wish" ? "还没投" : "默认今天"} onChange={(appliedOn) => set({ appliedOn })} />
          </Field>
        </div>
        <Field label="岗位描述（JD）" htmlFor="job-jd" hint="粘贴招聘页上的职责与要求，之后可以据此生成学习计划。岗位下线了也还看得到。" error={errors.jd}>
          <Textarea id="job-jd" rows={4} maxLength={8000} value={v.jd} onChange={(e) => set({ jd: e.target.value })} />
        </Field>
        <Disclosure summary="链接、地点、薪资和备注" defaultOpen={!!(v.link || v.place || v.salary || v.notes)}>
          <div className="space-y-4 px-0.5 pb-1">
            <Field label="招聘链接" htmlFor="job-link" error={errors.link}>
              <Input id="job-link" type="url" inputMode="url" value={v.link} maxLength={1000} placeholder="https://" onChange={(e) => set({ link: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="地点" htmlFor="job-place" error={errors.place}>
                <Input id="job-place" value={v.place} maxLength={60} placeholder="例如：上海 / 远程" onChange={(e) => set({ place: e.target.value })} />
              </Field>
              <Field label="薪资" htmlFor="job-salary" error={errors.salary}>
                <Input id="job-salary" value={v.salary} maxLength={60} placeholder="例如：25k × 15" onChange={(e) => set({ salary: e.target.value })} />
              </Field>
            </div>
            <Field label="备注" htmlFor="job-notes" error={errors.notes}>
              <Textarea id="job-notes" rows={3} maxLength={2000} value={v.notes} placeholder="内推人、联系方式、想问的问题……" onChange={(e) => set({ notes: e.target.value })} />
            </Field>
          </div>
        </Disclosure>
        {message && <Alert tone="error">{message}</Alert>}
      </div>
    </Dialog>
  );
}
