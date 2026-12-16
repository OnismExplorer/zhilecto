import { clsx } from "clsx";
import { ArrowLeft, History } from "lucide-react";
import Link from "next/link";
import { formatDateTime } from "@/lib/time";
import { NAV_BACK } from "@/lib/motion/nav";
import type { Field } from "../fields";
import { RestoreButton } from "./restore-button";
import { VersionDiff } from "./version-diff";

export type HistoryEntry = { id: string; version: number; createdAt: Date; fields: Field[] };

/**
 * 历史版本: the versions on one side (current first), on the other what the chosen one differs
 * in from the current content, with a way to restore it. On phones the list comes first and
 * choosing a version jumps to the comparison.
 */
export function HistoryView({
  kind,
  itemId,
  itemTitle,
  back,
  current,
  entries,
  selected,
  tz,
}: {
  kind: "question" | "knowledge";
  itemId: string;
  itemTitle: string;
  back: string;
  current: { version: number; updatedAt: Date; fields: Field[] };
  entries: HistoryEntry[];
  selected: string | null;
  tz: string;
}) {
  const chosen = entries.find((e) => e.id === selected) ?? entries[0] ?? null;
  const base = kind === "question" ? `/questions/${itemId}/history` : `/knowledge/${itemId}/history`;
  return (
    <div>
      <Link href={back} transitionTypes={NAV_BACK} className="mb-6 inline-flex h-10 items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {kind === "question" ? "返回题目" : "返回知识点"}
      </Link>
      <header className="mb-8">
        <h1 className="text-title font-semibold tracking-tight">历史版本</h1>
        <p className="mt-2 line-clamp-2 text-body text-ink-3">{itemTitle}</p>
      </header>

      {entries.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
          <History className="mb-3 size-8 text-ink-3" aria-hidden="true" />
          <p className="font-medium">还没有较早的版本</p>
          <p className="mt-1 max-w-sm text-sm text-ink-3">修改并保存后，修改前的内容会保留在这里。十分钟内的连续修改算作一次。</p>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <nav aria-label="版本" className="lg:sticky lg:top-12 lg:self-start">
            <ol className="relative space-y-1 before:absolute before:top-4 before:bottom-4 before:left-[0.6875rem] before:w-px before:bg-line">
              <li className="relative flex items-start gap-3 rounded-xl px-1 py-2">
                <span className="relative z-10 mt-1 size-3 shrink-0 rounded-full border-2 border-surface bg-pine ring-1 ring-pine" aria-hidden="true" />
                <span className="min-w-0 text-sm">
                  <span className="font-medium">当前版本</span>
                  <span className="ml-1.5 text-ink-3">第 {current.version} 版</span>
                  <span className="block text-meta text-ink-3">更新于 {formatDateTime(current.updatedAt, tz)}</span>
                </span>
              </li>
              {entries.map((e) => {
                const active = chosen?.id === e.id;
                return (
                  <li key={e.id}>
                    <Link
                      href={`${base}?rev=${e.id}#compare`}
                      scroll={false}
                      aria-current={active ? "true" : undefined}
                      className={clsx("relative flex items-start gap-3 rounded-xl px-1 py-2 transition-colors", active ? "bg-pine-soft" : "hover:bg-surface-2")}
                    >
                      <span className={clsx("relative z-10 mt-1 size-3 shrink-0 rounded-full border-2 border-surface", active ? "bg-pine ring-1 ring-pine" : "bg-line-strong")} aria-hidden="true" />
                      <span className="min-w-0 text-sm">
                        <span className={clsx("font-medium", active && "text-pine")}>第 {e.version} 版</span>
                        <span className="block text-meta text-ink-3">使用至 {formatDateTime(e.createdAt, tz)}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
            <p className="mt-4 px-1 text-meta leading-relaxed text-ink-3">每次修改前的内容都会保留，十分钟内的连续修改算作一次；最多保留 50 个版本。</p>
          </nav>

          {chosen && (
            <section id="compare" aria-labelledby="compare-heading" className="min-w-0 scroll-mt-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="compare-heading" className="font-semibold">
                    第 {chosen.version} 版与当前版本的不同
                  </h2>
                  <p className="mt-0.5 text-meta text-ink-3">
                    <span className="mr-3 inline-flex items-center gap-1">
                      <span className="inline-block size-2.5 rounded-sm bg-again-soft ring-1 ring-again/40" aria-hidden="true" />
                      第 {chosen.version} 版中的内容
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block size-2.5 rounded-sm bg-good-soft ring-1 ring-good/40" aria-hidden="true" />
                      现在的内容
                    </span>
                  </p>
                </div>
                <RestoreButton kind={kind} itemId={itemId} revisionId={chosen.id} version={chosen.version} currentVersion={current.version} back={back} />
              </div>
              <VersionDiff before={chosen.fields} after={current.fields} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
