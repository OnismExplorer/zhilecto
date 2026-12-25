"use client";

import { clsx } from "clsx";
import { ArrowRight, BriefcaseBusiness, CalendarClock, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { EmptyState } from "@/components/ui/empty-state";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { deleteJobAction, moveJobAction } from "../actions";
import { columnOf, COLUMNS, daysBetween, nextRound, QUIET_DAYS, roundWhen, STAGE_LABEL, STAGES, type ColumnKey, type Job, type Stage } from "../stages";
import { JobDialog } from "./job-dialog";

/** What a card says under the company: the next round, or how long there has been no news. */
function Line({ job, now, today, tz }: { job: Job; now: Date; today: string; tz: string }) {
  const next = nextRound(job, now);
  if (next && columnOf(job.stage) !== "ended")
    return (
      <span className="flex items-center gap-1.5 text-pine">
        <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">
          {roundWhen(next.startsAt!, now, tz)} · {next.name}
        </span>
      </span>
    );
  if (columnOf(job.stage) === "ended") return <span>{STAGE_LABEL[job.stage]}</span>;
  const last = job.rounds.at(-1);
  if (last) return <span className="block truncate">{last.name}{last.outcome === "passed" ? "通过，等下一轮" : last.startsAt ? "已面，等结果" : "待定时间"}</span>;
  if (!job.appliedOn) return <span>还没投</span>;
  const days = daysBetween(today, job.appliedOn);
  return <span className={clsx(days >= QUIET_DAYS && job.stage === "applied" && "text-hard")}>{days <= 0 ? "今天投递" : days >= QUIET_DAYS && job.stage === "applied" ? `${days} 天没有消息` : `投递 ${days} 天`}</span>;
}

/**
 * The board of applications: a column for each stage on wide screens (cards can be dragged from
 * one to another), one stage at a time below that. Each card's menu moves it as well.
 */
export function JobBoard({ jobs: saved, now: at, today, tz }: { jobs: Job[]; now: string; today: string; tz: string }) {
  const now = new Date(at);
  const toast = useToast();
  const confirm = useConfirm();
  const [jobs, place] = useOptimistic(saved, (list: Job[], m: { id: string; stage: Stage | null }) => (m.stage ? list.map((j) => (j.id === m.id ? { ...j, stage: m.stage! } : j)) : list.filter((j) => j.id !== m.id)));
  const [, start] = useTransition();
  const [dialog, setDialog] = useState<{ job?: Job; stage?: Stage } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<ColumnKey | null>(null);
  const of = (key: ColumnKey) => jobs.filter((j) => columnOf(j.stage) === key);
  const [tab, setTab] = useState<ColumnKey>(() => (["interviewing", "applied", "wish", "offer", "ended"] as const).find((k) => saved.some((j) => columnOf(j.stage) === k)) ?? "applied");

  const move = (job: Job, stage: Stage) => {
    if (job.stage === stage) return;
    start(async () => {
      place({ id: job.id, stage });
      const res = await callAction(() => moveJobAction(job.id, stage));
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      toast({ tone: "success", title: `「${job.company}」移到${STAGE_LABEL[stage]}`, action: { label: "撤销", onClick: () => start(async () => void (await callAction(() => moveJobAction(job.id, job.stage)))) } });
    });
  };
  const remove = async (job: Job) => {
    if (!(await confirm({ title: `删除「${job.company}」这条投递？`, description: "各轮面试的安排和复盘会一起删除；已经存进题库的面试真题和学习计划不受影响。", confirmText: "删除", tone: "danger" }))) return;
    start(async () => {
      place({ id: job.id, stage: null });
      const res = await callAction(() => deleteJobAction(job.id));
      toast(res.ok ? { tone: "success", title: "已删除" } : { tone: "error", title: res.message });
    });
  };
  const menu = (job: Job): MenuItem[] => [
    ...STAGES.filter((s) => s !== job.stage).map((s) => ({ label: `移到${STAGE_LABEL[s]}`, icon: <ArrowRight />, onSelect: () => move(job, s) })),
    { label: "编辑", icon: <Pencil />, onSelect: () => setDialog({ job }) },
    { label: "删除", icon: <Trash2 />, tone: "danger" as const, onSelect: () => remove(job) },
  ];
  const companies = [...new Set(jobs.map((j) => j.company))];

  return (
    <>
      {jobs.length === 0 ? (
        <EmptyState
          icon={<BriefcaseBusiness className="size-5" />}
          title="还没有投递记录"
          actions={
            <Button variant="primary" onClick={() => setDialog({})}>
              <Plus className="size-4" aria-hidden="true" />
              添加投递
            </Button>
          }
        >
          把投了的、想投的公司记在这里。安排好的面试会出现在「今日」和日历里，提前一天和一小时提醒你，面完来这里复盘。
        </EmptyState>
      ) : (
        <>
          <Segmented
            className="mb-4 w-full @5xl/page:hidden"
            grid="grid-cols-5"
            aria-label="进度"
            value={tab}
            onChange={setTab}
            options={COLUMNS.map((c) => ({
              value: c.key,
              label: (
                <span className="flex items-center gap-1 text-meta sm:text-sm">
                  {c.label}
                  {of(c.key).length > 0 && <span className="tabular text-xs text-ink-3 max-sm:hidden">{of(c.key).length}</span>}
                </span>
              ),
            }))}
          />
          <div className="grid items-start gap-3 @5xl/page:grid-cols-5">
            {COLUMNS.map((c) => {
              const list = of(c.key);
              return (
                <section
                  key={c.key}
                  aria-label={c.label}
                  data-column={c.key}
                  onDragOver={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    if (over !== c.key) setOver(c.key);
                  }}
                  onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const job = jobs.find((j) => j.id === drag);
                    setDrag(null);
                    setOver(null);
                    if (job && columnOf(job.stage) !== c.key) move(job, c.stages[0]);
                  }}
                  className={clsx(
                    "min-w-0 rounded-2xl transition-[background-color,box-shadow] duration-200 @5xl/page:min-h-40 @5xl/page:bg-wash-1 @5xl/page:p-2",
                    tab !== c.key && "hidden @5xl/page:block",
                    over === c.key && "bg-pine-soft shadow-[inset_0_0_0_1.5px_var(--pine)]",
                  )}
                >
                  <h2 className="hidden items-center justify-between px-2 pt-1 pb-2 text-sm font-medium text-ink-2 @5xl/page:flex">
                    {c.label}
                    <span className="tabular text-xs font-normal text-ink-3">{list.length}</span>
                  </h2>
                  <ul className="grid gap-2 @2xl/page:grid-cols-2 @5xl/page:grid-cols-1">
                    {list.map((job) => (
                      <li
                        key={job.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", job.company);
                          setDrag(job.id);
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setOver(null);
                        }}
                        className={clsx("zl-breathe group relative rounded-xl border border-line bg-surface shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] hover:border-line-strong", drag === job.id && "opacity-50")}
                      >
                        <Link href={`/jobs/${job.id}`} draggable={false} className="block rounded-xl p-3.5 pr-12">
                          <span className="block truncate font-medium group-hover:text-pine">{job.company}</span>
                          {job.role && <span className="mt-0.5 block truncate text-sm text-ink-2">{job.role}</span>}
                          <span className="mt-2 block text-xs text-ink-3">
                            <Line job={job} now={now} today={today} tz={tz} />
                          </span>
                        </Link>
                        <span className="absolute top-1 right-1">
                          <Menu label={`「${job.company}」的操作`} items={menu(job)} />
                        </span>
                      </li>
                    ))}
                  </ul>
                  {list.length === 0 && <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-xs text-ink-3">{c.key === "ended" ? "没有结束的" : "还没有"}</p>}
                </section>
              );
            })}
          </div>
        </>
      )}
      {dialog && <JobDialog {...dialog} companies={companies} onClose={() => setDialog(null)} />}
    </>
  );
}

/** 添加投递 in the page's header. */
export function AddJobButton({ companies }: { companies: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden="true" />
        添加投递
      </Button>
      {open && <JobDialog companies={companies} onClose={() => setOpen(false)} />}
    </>
  );
}
