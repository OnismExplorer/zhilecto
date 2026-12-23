"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { PILL_STYLE, useSlidingPill } from "./choice";
import { Glide } from "./glide";
import { Select } from "./select";

export const PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100];
/** Pages shown on each side of the current one. */
const SPAN = 3;
/** How far the ellipsis buttons jump. */
const JUMP = 5;

/**
 * Pagination: total and range, previous / next, the current page with three on each side plus
 * the first and last, ellipses that jump five pages, the page size and "跳至 … 页". The highlight
 * springs to the new page and numbers entering the window slide in from the direction of travel.
 * With `link` pages are links that keep the list's other query parameters (server-rendered lists:
 * `page` and `size` are set, `size` only when it differs from `defaultPageSize`); with `onChange`
 * they are buttons.
 */
export function Pagination({
  page,
  total,
  pageSize,
  onChange,
  link,
  defaultPageSize = 10,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  showJumper,
  unit = "条",
  className,
}: {
  page: number;
  total: number;
  pageSize: number;
  onChange?: (page: number, pageSize: number) => void;
  link?: { path: string; params: Record<string, string> };
  defaultPageSize?: number;
  /** Empty hides the page size control. */
  pageSizeOptions?: number[];
  /** Default: when there are more than five pages. */
  showJumper?: boolean;
  unit?: string;
  className?: string;
}) {
  const router = useRouter();
  const hrefFor = link
    ? (p: number, size: number) => {
        const q = new URLSearchParams(link.params);
        q.delete("page");
        q.delete("size");
        if (p > 1) q.set("page", String(p));
        if (size !== defaultPageSize) q.set("size", String(size));
        const qs = q.toString();
        return qs ? `${link.path}?${qs}` : link.path;
      }
    : null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), pages);
  // Which way the last move went (derived during render when the page changes).
  const [seen, setSeen] = useState({ page: current, direction: "next" as "next" | "prev" });
  if (seen.page !== current) setSeen({ page: current, direction: current > seen.page ? "next" : "prev" });
  const direction = seen.page !== current ? (current > seen.page ? "next" : "prev") : seen.direction;
  const track = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  useSlidingPill(track, pill, `[data-page="${current}"]`, [current, pages]);
  const [jump, setJump] = useState("");
  const [invalid, setInvalid] = useState(false);
  const jumpInput = useRef<HTMLInputElement>(null);
  const jumpId = useId();

  if (total <= 0 || (pages <= 1 && pageSizeOptions.length === 0)) return null;
  const go = (p: number, size = pageSize) => {
    const target = Math.min(Math.max(1, p), Math.max(1, Math.ceil(total / size)));
    if (hrefFor) router.push(hrefFor(target, size));
    else onChange?.(target, size);
  };
  const changeSize = (size: number) => go(Math.floor(((current - 1) * pageSize) / size) + 1, size);

  const from = Math.max(1, current - SPAN);
  const to = Math.min(pages, current + SPAN);
  const numbers: (number | "prev-jump" | "next-jump")[] = [];
  if (from > 1) numbers.push(1);
  if (from > 2) numbers.push("prev-jump");
  for (let p = from; p <= to; p++) numbers.push(p);
  if (to < pages - 1) numbers.push("next-jump");
  if (to < pages) numbers.push(pages);

  const cell = "zl-press tabular relative z-[1] inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-sm pointer-coarse:h-11 pointer-coarse:min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";
  const item = (p: number, body: ReactNode, opts: { label?: string; className?: string; rel?: string; current?: boolean; disabled?: boolean; key?: string } = {}) => {
    const cls = clsx(cell, opts.disabled ? "pointer-events-none text-ink-3/40" : opts.current ? "font-semibold text-on-pine" : "text-ink-2 hover:text-ink", opts.className);
    const common = { "data-glide": opts.current ? undefined : true, "aria-label": opts.label, "aria-current": opts.current ? ("page" as const) : undefined, "data-page": opts.key ? undefined : p, className: cls };
    if (hrefFor && !opts.disabled && !opts.current)
      return (
        <Link key={opts.key ?? p} href={hrefFor(p, pageSize)} rel={opts.rel} {...common}>
          {body}
        </Link>
      );
    return (
      <button key={opts.key ?? p} type="button" disabled={opts.disabled || opts.current} onClick={() => go(p)} {...common}>
        {body}
      </button>
    );
  };

  const start = (current - 1) * pageSize + 1;
  const end = Math.min(current * pageSize, total);
  const enter = direction === "next" ? "zl-pager-in-next" : "zl-pager-in-prev";

  return (
    <nav aria-label="分页" className={clsx("flex flex-wrap items-center justify-between gap-x-4 gap-y-3", className)}>
      <p className="tabular text-xs text-ink-3" aria-live="polite">
        第 {start}–{end} {unit}，共 {total} {unit}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {pages > 1 && (
          <div ref={track} className="zl-glide-track relative flex items-center gap-0.5 rounded-xl border border-line bg-surface p-1 shadow-soft">
            <Glide hover className="rounded-lg bg-wash-2" />
            <span ref={pill} aria-hidden="true" className="absolute top-0 left-0 rounded-lg bg-gradient-to-b from-[color-mix(in_oklab,var(--pine)_86%,white)] to-pine shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_2px_8px_-3px_color-mix(in_oklab,var(--pine)_60%,transparent)]" style={PILL_STYLE} />
            {item(current - 1, <ChevronLeft className="size-4" aria-hidden="true" />, { label: "上一页", rel: "prev", disabled: current <= 1, key: "prev" })}
            {numbers.map((n) => {
              if (n === "prev-jump" || n === "next-jump") {
                const back = n === "prev-jump";
                const target = back ? current - JUMP : current + JUMP;
                const Icon = back ? ChevronsLeft : ChevronsRight;
                return item(
                  target,
                  <>
                    <span className="transition-opacity group-hover/jump:opacity-0 group-focus-visible/jump:opacity-0" aria-hidden="true">
                      …
                    </span>
                    <Icon className="absolute size-4 scale-75 opacity-0 transition-all group-hover/jump:scale-100 group-hover/jump:opacity-100 group-focus-visible/jump:scale-100 group-focus-visible/jump:opacity-100" aria-hidden="true" />
                  </>,
                  { label: back ? `向前 ${JUMP} 页` : `向后 ${JUMP} 页`, key: n, className: "group/jump hidden text-ink-3 sm:inline-flex" },
                );
              }
              const far = Math.abs(n - current) > 1 && n !== 1 && n !== pages;
              return item(n, n, { label: `第 ${n} 页`, current: n === current, className: clsx(far && "hidden sm:inline-flex", n !== current && enter) });
            })}
            {item(current + 1, <ChevronRight className="size-4" aria-hidden="true" />, { label: "下一页", rel: "next", disabled: current >= pages, key: "next" })}
          </div>
        )}
        {pageSizeOptions.length > 0 && (
          <Select aria-label="每页条数" value={String(pageSize)} onChange={(e) => changeSize(Number(e.target.value))} className="h-9! w-auto! rounded-tile! text-sm">
            {[...new Set([...pageSizeOptions, pageSize])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                {n} {unit}/页
              </option>
            ))}
          </Select>
        )}
        {/* Not a form: the pager is also used inside forms (the test cases of a question). */}
        {(showJumper ?? pages > 5) && (
          <div
            className="hidden items-center gap-1.5 text-sm text-ink-3 sm:flex"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              const n = Number(jump);
              if (!Number.isInteger(n) || n < 1 || n > pages) {
                setInvalid(true);
                jumpInput.current?.animate([{ transform: "none" }, { transform: "translateX(-5px)" }, { transform: "translateX(5px)" }, { transform: "translateX(-3px)" }, { transform: "none" }], { duration: 320, easing: "ease-out" });
                return;
              }
              setInvalid(false);
              setJump("");
              go(n);
            }}
          >
            <label htmlFor={jumpId}>跳至</label>
            <input
              ref={jumpInput}
              id={jumpId}
              inputMode="numeric"
              value={jump}
              onChange={(e) => (setJump(e.target.value.replace(/\D/g, "").slice(0, 6)), setInvalid(false))}
              aria-invalid={invalid || undefined}
              aria-describedby={`${jumpId}-hint`}
              placeholder={String(current)}
              className="zl-field tabular h-9 w-14 rounded-tile px-2 text-center text-ink outline-none"
            />
            <span id={`${jumpId}-hint`}>
              页<span className="sr-only">，共 {pages} 页，按回车跳转</span>
            </span>
            {invalid && (
              <span role="alert" className="text-xs text-again">
                1–{pages}
              </span>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}
