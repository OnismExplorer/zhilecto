"use client";

import { clsx } from "clsx";
import { BadgeCheck, BookOpen, Check, Cpu, Database, FileUp, Monitor, PenLine, Server, Sigma, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { WatercolorBloom } from "@/components/ui/nature";
import { callAction } from "@/lib/result";
import { subscribeAction } from "../actions";

export type CatalogBank = { id: string; name: string; description: string; category: string; questionCount: number; joined: boolean };

/** An icon for a direction, from its name (directions are free text set by administrators). */
function directionIcon(category: string) {
  const c = category.toLowerCase();
  if (/前端|web|react|vue|javascript|css/.test(c)) return Monitor;
  if (/后端|服务|java|go|server|后台/.test(c)) return Server;
  if (/数据库|sql|存储|redis/.test(c)) return Database;
  if (/算法|数据结构|数学/.test(c)) return Sigma;
  if (/基础|网络|系统|计算机/.test(c)) return Cpu;
  return BookOpen;
}

/** Official banks by direction, in the order they first appear. */
function byDirection(banks: CatalogBank[]) {
  const groups = new Map<string, CatalogBank[]>();
  for (const b of banks) groups.set(b.category || "其他", [...(groups.get(b.category || "其他") ?? []), b]);
  return [...groups.entries()];
}

/** Adds an official bank to the user's library (or says it is already there). */
export function JoinOfficialButton({ bankId, joined, size = "sm" }: { bankId: string; joined: boolean; size?: "sm" | "md" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (joined)
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-pine">
        <Check className="size-3.5" aria-hidden="true" />
        已加入 · 自动同步
      </span>
    );
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        size={size}
        variant="secondary"
        loading={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await callAction(() => subscribeAction({ bankId }));
            if (!res.ok) return setError(res.message);
            router.refresh();
          })
        }
      >
        加入我的题库
      </Button>
      {error && <span className="text-xs text-again">{error}</span>}
    </span>
  );
}

/** 题库广场: the official banks, by direction. */
export function OfficialCatalog({ banks }: { banks: CatalogBank[] }) {
  return (
    // Directions side by side, each a column of its banks.
    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-8 @3xl/page:grid-cols-2 @7xl/page:grid-cols-3">
      {byDirection(banks).map(([direction, list]) => {
        const Icon = directionIcon(direction);
        return (
          <section key={direction}>
            <h3 className="mb-3 flex items-center gap-2 text-meta font-semibold tracking-wide text-ink-3">
              <Icon className="size-4" aria-hidden="true" />
              {direction}
            </h3>
            <ul className="grid grid-cols-1 gap-3">
              {list.map((b) => (
                <li key={b.id} className="zl-breathe flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)]">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/banks/${b.id}`} className="min-w-0 font-semibold hover:text-pine">
                      {b.name}
                    </Link>
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-pine-soft px-2 py-0.5 text-2xs font-medium text-pine">
                      <BadgeCheck className="size-3" aria-hidden="true" />
                      官方
                    </span>
                  </div>
                  {b.description && <p className="mt-1 line-clamp-2 text-sm text-ink-3">{b.description}</p>}
                  <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                    <span className="tabular text-xs text-ink-3">{b.questionCount} 道题</span>
                    <JoinOfficialButton bankId={b.id} joined={b.joined} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/**
 * First run (an empty library): pick the directions to prepare for and join their official banks
 * in one go, so the first review is a click away. Importing, a job description or writing
 * questions by hand stay one step aside.
 */
export function FirstRunSetup({ banks, extra }: { banks: CatalogBank[]; extra?: ReactNode }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const picked = banks.filter((b) => chosen.has(b.id));
  const questions = picked.reduce((n, b) => n + b.questionCount, 0);
  const toggle = (id: string) =>
    setChosen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const join = () =>
    start(async () => {
      setError(null);
      setProgress({ done: 0, total: picked.length });
      for (const [i, b] of picked.entries()) {
        const res = await callAction(() => subscribeAction({ bankId: b.id }));
        if (!res.ok) {
          setProgress(null);
          return setError(`「${b.name}」没有加入成功：${res.message}`);
        }
        setProgress({ done: i + 1, total: picked.length });
      }
      router.refresh();
    });

  return (
    <section className="relative overflow-hidden rounded-card border border-line bg-surface p-5 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-md)] sm:p-8" aria-labelledby="first-run-title">
      <WatercolorBloom tone="meadow" className="-top-28 -right-24 size-80" />
      <div className="relative max-w-2xl">
        <p className="flex items-center gap-1.5 text-meta font-medium text-pine">
          <Sparkles className="size-4" aria-hidden="true" />
          第一步
        </p>
        <h2 id="first-run-title" className="mt-1.5 text-heading font-semibold tracking-tight sm:text-title">
          你在准备哪些方向？
        </h2>
        <p className="mt-2 text-body leading-relaxed text-ink-3">选几套官方题库加入你的题库，马上就能开始第一次复习。之后官方更新题目时，你的题库会自动同步。</p>
      </div>

      <div className="relative mt-7 grid grid-cols-1 items-start gap-x-5 gap-y-6 @3xl/page:grid-cols-2 @7xl/page:grid-cols-3">
        {byDirection(banks).map(([direction, list]) => {
          const Icon = directionIcon(direction);
          return (
            <fieldset key={direction} className="min-w-0">
              <legend className="mb-2.5 flex items-center gap-2 text-meta font-semibold tracking-wide text-ink-3">
                <Icon className="size-4" aria-hidden="true" />
                {direction}
              </legend>
              <div className="grid grid-cols-1 gap-3">
                {list.map((b) => {
                  const on = chosen.has(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={pending || b.joined}
                      onClick={() => toggle(b.id)}
                      className={clsx(
                        "zl-press flex items-center gap-3.5 rounded-2xl border px-5 py-4 text-left [--press-shadow:400ms] [--press-tint:400ms] disabled:cursor-default",
                        on
                          ? "border-[color-mix(in_oklab,var(--pine)_45%,var(--line-strong))] bg-[color-mix(in_oklab,var(--pine-soft)_70%,var(--surface))] outline-[1.5px] outline-offset-[3px] outline-pine outline-solid"
                          : "border-line-strong bg-surface shadow-[0_1px_2px_rgb(var(--shade)/0.04)] hover:border-[color-mix(in_oklab,var(--ink)_20%,var(--line-strong))] hover:shadow-card",
                        b.joined && "opacity-60",
                      )}
                    >
                      <span
                        className={clsx(
                          "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors duration-300",
                          on || b.joined ? "border-pine bg-pine text-on-pine" : "border-field-line bg-surface",
                        )}
                        aria-hidden="true"
                      >
                        <Check className="size-3.5 transition-transform" style={{ transform: on || b.joined ? "scale(1)" : "scale(0)", transitionDuration: "var(--spring-bouncy-ms)", transitionTimingFunction: "var(--spring-bouncy)" }} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-ink">{b.name}</span>
                        <span className="mt-0.5 block truncate text-xs text-ink-3">
                          {b.joined ? "已加入" : `${b.questionCount} 道题`}
                          {b.description && ` · ${b.description}`}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>

      <div className="relative mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button variant="primary" size="lg" loading={pending} disabled={!picked.length} onClick={join} className="min-w-52">
          {progress ? `正在加入 ${progress.done} / ${progress.total}` : picked.length ? `加入 ${picked.length} 套题库 · ${questions} 道题` : "先选择要加入的题库"}
        </Button>
        <span className="text-sm text-ink-3">也可以</span>
        <Link href="/manage/import" className={buttonClass("ghost", "sm")}>
          <FileUp className="size-4" aria-hidden="true" />
          导入自己的资料
        </Link>
        <Link href="/questions/new" className={buttonClass("ghost", "sm")}>
          <PenLine className="size-4" aria-hidden="true" />
          自己录一道题
        </Link>
        {extra}
      </div>
      {error && (
        <Alert tone="error" className="relative mt-4">
          {error}
        </Alert>
      )}
    </section>
  );
}
