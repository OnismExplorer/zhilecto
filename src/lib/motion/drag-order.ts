"use client";

import { useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { useFlip } from "./flip";

/**
 * Reordering a vertical list whose items carry `data-flip="<id>"`: drag one by its handle (it
 * changes places as it passes the middle of the next one), or Alt + ↑ / ↓ on a focused item. Items
 * glide to their places.
 */
export function useDragOrder(list: RefObject<HTMLElement | null>, ids: string[], onChange: (ids: string[]) => void, locked = false) {
  const [dragging, setDragging] = useState<string | null>(null);
  useFlip(list, ids.join());

  const move = (from: number, to: number) => {
    if (locked || to < 0 || to >= ids.length || from === to) return;
    const next = [...ids];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    onChange(next);
  };
  const end = () => setDragging(null);

  /** Handlers of an item's drag handle. */
  const handle = (id: string) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (locked || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(id);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!dragging || !list.current) return;
      const from = ids.indexOf(dragging);
      // The slot whose middle the pointer has passed.
      let to = from;
      [...list.current.querySelectorAll<HTMLElement>("[data-flip]")].forEach((el, i) => {
        const r = el.getBoundingClientRect();
        if (i < from && e.clientY < r.top + r.height / 2) to = Math.min(to, i);
        if (i > from && e.clientY > r.top + r.height / 2) to = Math.max(to, i);
      });
      if (to !== from) move(from, to);
    },
    onPointerUp: end,
    onPointerCancel: end,
  });

  /** Alt + ↑ / ↓ on the item itself. */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, i: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const id = ids[i];
    move(i, i + (e.key === "ArrowUp" ? -1 : 1));
    // Keep focus on the moved item (by id: the list may not have re-rendered by the next frame).
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-flip="${CSS.escape(id)}"]`)?.focus());
  };

  return { dragging, move, handle, onKeyDown };
}
