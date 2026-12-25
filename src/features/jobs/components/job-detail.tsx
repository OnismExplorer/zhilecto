"use client";

import { clsx } from "clsx";
import { CalendarPlus, Check, ChevronDown, CircleSlash, MapPin, Pencil, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field, Select } from "@/components/ui/field";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { JdPlanButton } from "@/features/plans/components/jd-plan-dialog";
import { PracticeTheseButton } from "@/features/practice/components/practice-these";
import { callAction, type ActionResult } from "@/lib/result";
import { deleteJobAction, deleteRoundAction, linkPlanAction, moveJobAction, saveRoundAction } from "../actions";
import { MODE_LABEL, OUTCOME_LABEL, roundWhen, STAGE_LABEL, STAGES, type Job, type Round, type RoundOutcome } from "../stages";
import { JobDialog } from "./job-dialog";
import { RoundDialog } from "./round-dialog";

function useRun() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = <T,>(fn: () => Promise<ActionResult<T>>, done?: (data: T) => void) =>
    start(async () => {
      const res = await callAction(fn);
      if (res.ok) done?.(res.data);
      else toast({ tone: "error", title: res.message });
    });
  return [run, pending] as const;
}

/** The page header's controls: the stage, editing, deleting. */
export function JobActions({ job }: { job: Job }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [run] = useRun();
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Menu
        label="改变进度"
        trigger={
          <span className="flex items-center gap-1.5 pl-2 text-sm font-medium text-pine" data-testid="job-stage">
            {STAGE_LABEL[job.stage]}
            <ChevronDown className="size-4" aria-hidden="true" />
          </span>
        }
        items={STAGES.map((s) => ({ label: STAGE_LABEL[s], icon: s === job.stage ? <Check /> : undefined, disabled: s === job.stage, onSelect: () => run(() => moveJobAction(job.id, s)) }))}
      />
      <Button onClick={() => setEditing(true)}>
        <Pencil className="size-4" aria-hidden="true" />
        编辑
      </Button>
      <Menu
        items={[
          {
            label: "删除",
            icon: <Trash2 />,
            tone: "danger",
            onSelect: async () => {
              if (await confirm({ title: `删除「${job.company}」这条投递？`, description: "各轮面试的安排和复盘会一起删除；已经存进题库的面试真题和学习计划不受影响。", confirmText: "删除", tone: "danger" }))
                run(() => deleteJobAction(job.id), () => router.push("/jobs"));
            },
          },
        ]}
      />
      {editing && <JobDialog job={job} onClose={() => setEditing(false)} />}
    </>
  );
}

const TONE: Record<RoundOutcome, string> = { pending: "bg-pine-soft text-pine", passed: "bg-good-soft text-good", failed: "bg-again-soft text-again", cancelled: "bg-wash-2 text-ink-3" };
const isLink = (s: string) => /^https?:\/\/\S+$/i.test(s);

/** The rounds in order, each with its time, place, result and 复盘. `clock` is each one's local time. */
export function JobRounds({ job, now: at, tz, clock }: { job: Job; now: string; tz: string; clock: Record<string, string> }) {
  const now = new Date(at);
  const confirm = useConfirm();
  const [run] = useRun();
  const [dialog, setDialog] = useState<{ round?: Round } | null>(null);
  const taken = job.rounds.map((r) => r.name);
  const mark = (r: Round, outcome: RoundOutcome) =>
    run(() => saveRoundAction(job.id, r.id, { name: r.name, at: clock[r.id] ?? "", minutes: r.minutes, mode: r.mode, place: r.place, note: r.note, outcome }));
  const menu = (r: Round): MenuItem[] => [
    ...(r.outcome !== "passed" ? [{ label: "标为通过", icon: <Check />, onSelect: () => mark(r, "passed") }] : []),
    ...(r.outcome !== "failed" ? [{ label: "标为未通过", icon: <X />, onSelect: () => mark(r, "failed") }] : []),
    ...(r.outcome !== "cancelled" ? [{ label: "标为已取消", icon: <CircleSlash />, onSelect: () => mark(r, "cancelled") }] : []),
    { label: "编辑", icon: <Pencil />, onSelect: () => setDialog({ round: r }) },
    {
      label: "删除",
      icon: <Trash2 />,
      tone: "danger" as const,
      onSelect: async () => {
        if (await confirm({ title: `删除「${r.name}」？`, description: "它的安排和复盘会删除，已经存进题库的题不受影响。", confirmText: "删除", tone: "danger" })) run(() => deleteRoundAction(r.id));
      },
    },
  ];
  return (
    <section aria-labelledby="rounds-title">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="rounds-title" className="font-semibold">
          面试安排
        </h2>
        <Button size="sm" onClick={() => setDialog({})}>
          <CalendarPlus className="size-4" aria-hidden="true" />
          安排面试
        </Button>
      </div>
      {job.rounds.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong px-5 py-8 text-center text-sm text-ink-3">收到面试通知后在这里安排，进「今日」和日历，到时提醒你。</p>
      ) : (
        <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {job.rounds.map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-4 pr-2 pl-4 sm:pl-5" data-testid="round">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={clsx("font-medium", r.outcome === "cancelled" && "text-ink-3 line-through")}>{r.name}</span>
                  <Badge className={TONE[r.outcome]}>{r.outcome === "pending" && r.startsAt && new Date(r.startsAt) < now ? "等结果" : OUTCOME_LABEL[r.outcome]}</Badge>
                </div>
                <p className="mt-1 text-sm text-ink-2">
                  {r.startsAt ? roundWhen(r.startsAt, now, tz) : "时间待定"}
                  <span className="text-ink-3">
                    {" "}
                    · {MODE_LABEL[r.mode]} · {r.minutes} 分钟
                  </span>
                </p>
                {r.place && (
                  <p className="mt-1 flex items-start gap-1.5 text-sm text-ink-3">
                    <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {isLink(r.place) ? (
                      <a href={r.place} target="_blank" rel="noreferrer" className="min-w-0 truncate text-pine underline underline-offset-2">
                        {r.place}
                      </a>
                    ) : (
                      <span className="min-w-0 break-words">{r.place}</span>
                    )}
                  </p>
                )}
                {r.note && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-3">{r.note}</p>}
                {(r.reviewNote || r.questionIds.length > 0) && (
                  <div className="mt-3 rounded-xl bg-paper-2 px-3.5 py-3">
                    <p className="text-xs font-semibold tracking-wide text-pine">复盘</p>
                    {r.reviewNote && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{r.reviewNote}</p>}
                    {r.questionIds.length > 0 && <PracticeTheseButton questionIds={r.questionIds} size="sm" className="mt-2.5" label={`练这 ${r.questionIds.length} 道真题`} />}
                  </div>
                )}
              </div>
              <Menu label={`「${r.name}」的操作`} items={menu(r)} />
            </li>
          ))}
        </ol>
      )}
      {dialog && <RoundDialog jobId={job.id} round={dialog.round} at={dialog.round ? (clock[dialog.round.id] ?? "") : ""} taken={taken} onClose={() => setDialog(null)} />}
    </section>
  );
}

/** The study plan for this application: made from its JD, or one that exists. */
export function JobPlanPicker({ job, plans, aiEnabled, nextDate }: { job: Job; plans: { id: string; name: string }[]; aiEnabled: boolean; nextDate: string }) {
  const [run, pending] = useRun();
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-3">关联后，计划的目标日期会跟着下一轮面试走，面试前 30 天进入冲刺。</p>
      {job.jd.trim().length >= 30 ? (
        <JdPlanButton
          aiEnabled={aiEnabled}
          label="用岗位描述生成计划"
          jd={job.jd}
          date={nextDate}
          name={`${job.company}${job.role ? ` ${job.role}` : ""}`.slice(0, 60)}
          onCreated={(planId) => run(() => linkPlanAction(job.id, planId))}
        />
      ) : (
        aiEnabled && <p className="text-sm text-ink-3">填上岗位描述后，AI 可以据此生成计划。</p>
      )}
      {plans.length > 0 && (
        <Field label="或选一个已有的计划" htmlFor="job-plan">
          <Select id="job-plan" value="" disabled={pending} onChange={(e) => e.target.value && run(() => linkPlanAction(job.id, e.target.value))}>
            <option value="">选择计划</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </div>
  );
}

export function UnlinkPlanButton({ jobId }: { jobId: string }) {
  const [run, pending] = useRun();
  return (
    <Button variant="ghost" size="sm" loading={pending} onClick={() => run(() => linkPlanAction(jobId, null))}>
      取消关联
    </Button>
  );
}
