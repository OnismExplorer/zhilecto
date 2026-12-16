"use client";

import { clsx } from "clsx";
import { ArrowDownLeft, ArrowUpRight, ReceiptText } from "lucide-react";
import { useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { DateRangeField, type DateRange } from "@/components/ui/date-field";
import { Dialog } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { Spinner } from "@/components/ui/spinner";
import { callAction } from "@/lib/result";
import type { LedgerQuery } from "../service";
import { pointHistoryAction, type PointHistoryLine, type PointHistoryPage } from "../actions";

type Kind = LedgerQuery["kind"];
const PAGE_SIZES = [10, 20, 50];
const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];

/** "12月7日 周日", with the year when it is not this year's. */
function dayTitle(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${y !== new Date().getFullYear() ? `${y}年` : ""}${m}月${d}日 周${WEEKDAY[dow]}`;
}

/** Lines of one page, in runs of the same day (the order is kept: newest first). */
function byDay(lines: PointHistoryLine[]) {
  const out: { day: string; lines: PointHistoryLine[] }[] = [];
  for (const l of lines) {
    const last = out.at(-1);
    if (last?.day === l.day) last.lines.push(l);
    else out.push({ day: l.day, lines: [l] });
  }
  return out;
}

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

function Total({ label, value, count, tone }: { label: string; value: string; count?: number; tone: "good" | "ink" | "pine" }) {
  return (
    <div className="min-w-0 bg-surface px-3 py-3 sm:px-4">
      <div className="truncate text-2xs text-ink-3 sm:text-xs">
        {label}
        {count !== undefined && <span className="tabular"> · {count} 笔</span>}
      </div>
      <div className={clsx("tabular mt-1 truncate text-lg font-semibold sm:text-xl", tone === "good" ? "text-good" : tone === "pine" ? "text-pine" : "text-ink")}>{value}</div>
    </div>
  );
}

/**
 * 积分明细 behind a button, read like a statement: income, spending or both, over a range of
 * days, with the range's totals, a page at a time. Nothing is read until the dialog opens.
 */
export function PointHistoryButton() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("all");
  const [range, setRange] = useState<DateRange>({ start: "", end: "" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [data, setData] = useState<PointHistoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the latest request may land (filters can change faster than the server answers).
  const seq = useRef(0);

  const load = async (q: { kind: Kind; range: DateRange; page: number; pageSize: number }) => {
    const n = ++seq.current;
    setLoading(true);
    setError(null);
    const complete = !!(q.range.start && q.range.end);
    const res = await callAction(() =>
      pointHistoryAction({ kind: q.kind, from: complete ? q.range.start : null, to: complete ? q.range.end : null, page: q.page, pageSize: q.pageSize }),
    );
    if (n !== seq.current) return;
    setLoading(false);
    if (res.ok) setData(res.data);
    else setError(res.message);
  };
  const query = { kind, range, page, pageSize };
  const change = (next: Partial<typeof query>) => {
    // A new filter starts again from its first page.
    const q = { ...query, page: 1, ...next };
    setKind(q.kind);
    setRange(q.range);
    setPage(q.page);
    setPageSize(q.pageSize);
    void load(q);
  };
  const show = () => {
    setOpen(true);
    void load(query);
  };

  const dated = !!(range.start && range.end);
  const filtered = kind !== "all" || dated;
  const groups = data ? byDay(data.lines) : [];

  return (
    <>
      <Button onClick={show} aria-haspopup="dialog">
        <ReceiptText className="size-4" aria-hidden="true" />
        积分明细
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title="积分明细" description="每一笔积分的来去，可以按收入、支出和日期查看。">
        {/* Focus lands here, not in the date field (which would bring up the keyboard on phones). */}
        <div className="space-y-4 outline-none" tabIndex={-1} data-autofocus>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <Segmented
              aria-label="收支类型"
              size="sm"
              value={kind}
              onChange={(v) => change({ kind: v })}
              options={[
                { value: "all", label: "全部" },
                { value: "in", label: "收入" },
                { value: "out", label: "支出" },
              ]}
              full
              className="shrink-0 sm:w-auto"
            />
            <DateRangeField
              value={range}
              max={todayKey()}
              onChange={(r) => {
                // A range applies once both ends are chosen; clearing it shows everything again.
                if ((r.start && r.end) || (!r.start && !r.end)) change({ range: r });
                else setRange(r);
              }}
              className="min-w-0 flex-1"
            />
          </div>

          {error ? (
            <Alert tone="error" actions={<Button size="sm" onClick={() => void load(query)}>重试</Button>}>
              {error}
            </Alert>
          ) : !data ? (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-ink-3" role="status">
              <Spinner className="size-4" />
              正在读取…
            </div>
          ) : (
            <div className={clsx("space-y-4 transition-opacity duration-150", loading && "opacity-60")} aria-busy={loading || undefined}>
              <div className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-line bg-line" aria-label={dated ? "所选日期的合计" : "全部合计"} role="group">
                <Total label="收入" value={signed(data.income)} count={data.incomeCount} tone="good" />
                <Total label="支出" value={signed(-data.expense)} count={data.expenseCount} tone="ink" />
                <Total label="结余" value={signed(data.income - data.expense)} tone="pine" />
              </div>

              {groups.length ? (
                <div className="space-y-3">
                  {groups.map((g, gi) => (
                    <section key={`${g.day}-${gi}`} aria-label={dayTitle(g.day)}>
                      <h3 className="mb-1.5 px-1 text-xs font-medium text-ink-3">{dayTitle(g.day)}</h3>
                      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                        {g.lines.map((h, i) => (
                          <li key={i} className="flex items-center gap-3 px-4 py-3 text-sm">
                            <span
                              className={clsx("flex size-8 shrink-0 items-center justify-center rounded-full", h.delta > 0 ? "bg-good-soft text-good" : "bg-wash-2 text-ink-3")}
                              aria-hidden="true"
                            >
                              {h.delta > 0 ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{h.label}</span>
                              <span className="tabular text-xs text-ink-3">
                                {h.delta > 0 ? "收入" : "支出"} · {h.time}
                              </span>
                            </span>
                            <span className={clsx("tabular shrink-0 whitespace-nowrap font-semibold", h.delta > 0 ? "text-good" : "text-ink")}>{signed(h.delta)}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-3">
                  {filtered ? `这段时间没有${kind === "in" ? "收入" : kind === "out" ? "支出" : ""}记录。` : "还没有积分记录。完成今天的目标就能拿到第一分。"}
                </p>
              )}

              <Pagination
                page={page}
                total={data.total}
                pageSize={pageSize}
                pageSizeOptions={PAGE_SIZES}
                defaultPageSize={PAGE_SIZES[0]}
                unit="笔"
                onChange={(p, size) => change({ page: size === pageSize ? p : 1, pageSize: size })}
              />
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
