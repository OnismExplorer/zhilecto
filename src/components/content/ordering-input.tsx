"use client";

import { clsx } from "clsx";
import { ArrowDown, ArrowUp, Check, GripVertical, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Markdown } from "@/components/markdown";
import { useFlip } from "@/lib/motion/flip";
import type { ChoiceOption, OrderingKey } from "@/lib/question-types";

/**
 * 排序题: the items in the learner's order. Drag one by its handle (it changes places as it
 * passes the middle of the next one), or use its arrows — or Alt + ↑ / ↓ on a focused item.
 * Revealed, each item says whether it is in its place, and the right order is listed below.
 */
export function OrderingInput({
  options,
  order,
  onChange,
  disabled,
  reveal,
  celebrate,
}: {
  options: ChoiceOption[];
  order: string[];
  onChange: (order: string[]) => void;
  disabled?: boolean;
  reveal?: OrderingKey | null;
  celebrate?: boolean;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const byId = new Map(options.map((o) => [o.id, o]));
  const ids = [...order.filter((id) => byId.has(id)), ...options.map((o) => o.id).filter((id) => !order.includes(id))];
  useFlip(list, ids.join());
  const locked = disabled || !!reveal;

  const move = (from: number, to: number) => {
    if (locked || to < 0 || to >= ids.length || from === to) return;
    const next = [...ids];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    onChange(next);
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>, id: string) => {
    if (locked || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(id);
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (!dragging || !list.current) return;
    const from = ids.indexOf(dragging);
    const items = [...list.current.querySelectorAll<HTMLElement>("[data-flip]")];
    // The slot whose middle the pointer has passed.
    let to = from;
    items.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (i < from && e.clientY < r.top + r.height / 2) to = Math.min(to, i);
      if (i > from && e.clientY > r.top + r.height / 2) to = Math.max(to, i);
    });
    if (to !== from) move(from, to);
  };
  const endDrag = () => setDragging(null);

  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>, i: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const to = i + (e.key === "ArrowUp" ? -1 : 1);
    const id = ids[i];
    move(i, to);
    // Keep focus on the moved item (by id: the list may not have re-rendered by the next frame).
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-flip="${CSS.escape(id)}"]`)?.focus());
  };

  return (
    <div>
      {!reveal && <p className="mb-2 text-xs text-ink-3">拖动左侧手柄，或用箭头（Alt + ↑ / ↓）把各项排成正确顺序</p>}
      <ol ref={list} className="grid gap-2.5" aria-label="排序">
        {ids.map((id, i) => {
          const o = byId.get(id)!;
          const right = reveal ? reveal.order[i] === id : null;
          return (
            <li
              key={id}
              data-flip={id}
              tabIndex={locked ? undefined : 0}
              onKeyDown={(e) => onKeyDown(e, i)}
              data-dragging={dragging === id || undefined}
              aria-label={`第 ${i + 1} 位：${o.md}`}
              className={clsx(
                "zl-order-item relative flex items-center gap-2 rounded-2xl border bg-surface px-2 py-2 outline-none focus-visible:ring-2 focus-visible:ring-pine/50",
                right === null ? "border-line-strong" : right ? "border-good bg-good-soft" : "border-again bg-again-soft",
                celebrate && right === true && "zl-answer-right",
                celebrate && right === false && "zl-answer-wrong",
              )}
            >
              {!locked && (
                <span
                  className="flex size-9 shrink-0 cursor-grab items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2"
                  onPointerDown={(e) => onPointerDown(e, id)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  aria-hidden="true"
                >
                  <GripVertical className="size-4" />
                </span>
              )}
              <span className={clsx("tabular flex size-7 shrink-0 items-center justify-center rounded-full text-meta font-semibold", right === null ? "bg-paper-2 text-ink-2" : right ? "bg-good text-on-pine" : "bg-again text-white")} aria-hidden="true">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 text-body">
                <Markdown className="prose-option">{o.md}</Markdown>
              </span>
              {right !== null ? (
                <span className={clsx("inline-flex shrink-0 items-center gap-1 pr-1 text-xs font-medium", right ? "text-good" : "text-again")}>
                  {right ? <Check className="size-3.5" aria-hidden="true" /> : <X className="size-3.5" aria-hidden="true" />}
                  {right ? "位置正确" : `应在第 ${reveal!.order.indexOf(id) + 1} 位`}
                </span>
              ) : (
                !locked && (
                  <span className="flex shrink-0 gap-0.5">
                    <button type="button" tabIndex={-1} disabled={i === 0} onClick={() => move(i, i - 1)} className="flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30" aria-label={`上移：${o.md}`}>
                      <ArrowUp className="size-4" aria-hidden="true" />
                    </button>
                    <button type="button" tabIndex={-1} disabled={i === ids.length - 1} onClick={() => move(i, i + 1)} className="flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30" aria-label={`下移：${o.md}`}>
                      <ArrowDown className="size-4" aria-hidden="true" />
                    </button>
                  </span>
                )
              )}
            </li>
          );
        })}
      </ol>
      {reveal && reveal.order.some((id, i) => ids[i] !== id) && (
        <div className="mt-3 rounded-xl bg-paper-2/70 px-3 py-2 text-sm text-ink-2">
          <p className="mb-1 font-medium text-good">正确顺序</p>
          <ol className="list-decimal space-y-0.5 pl-5">
            {reveal.order.map((id) => (
              <li key={id}>{byId.get(id)?.md ?? id}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
