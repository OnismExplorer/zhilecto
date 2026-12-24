"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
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
  // What the drag under way works with: the list as it is now.
  const now = useRef({ ids, move });
  useLayoutEffect(() => {
    now.current = { ids, move };
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  /** Where the pointer has come to: the slot whose middle it has passed. Places at rest, not in mid-glide. */
  const slot = (from: number, y: number) => {
    const el = list.current!;
    const items = [...el.querySelectorAll<HTMLElement>("[data-flip]")];
    const box = el.getBoundingClientRect();
    const top = items[0]?.offsetParent === el ? box.top + el.clientTop - el.scrollTop : box.top - el.offsetTop;
    let to = from;
    items.forEach((item, i) => {
      const middle = top + item.offsetTop + item.offsetHeight / 2;
      if (i < from && y < middle) to = Math.min(to, i);
      if (i > from && y > middle) to = Math.max(to, i);
    });
    return to;
  };

  /** Handlers of an item's drag handle. */
  const handle = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (locked || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();
      stop.current?.();
      const pointer = e.pointerId;
      // Followed on the window: as the items change places the handle leaves the document for a
      // moment, which ends a pointer capture, and the release would then go unnoticed.
      const moved = (ev: PointerEvent) => {
        if (ev.pointerId !== pointer) return;
        if (ev.pointerType === "mouse" && !(ev.buttons & 1)) return end();
        const from = now.current.ids.indexOf(id);
        if (!list.current || from < 0) return;
        now.current.move(from, slot(from, ev.clientY));
      };
      const released = (ev: PointerEvent) => ev.pointerId === pointer && end();
      const end = () => {
        window.removeEventListener("pointermove", moved);
        window.removeEventListener("pointerup", released);
        window.removeEventListener("pointercancel", released);
        window.removeEventListener("blur", end);
        stop.current = null;
        setDragging(null);
      };
      window.addEventListener("pointermove", moved);
      window.addEventListener("pointerup", released);
      window.addEventListener("pointercancel", released);
      window.addEventListener("blur", end);
      stop.current = end;
      setDragging(id);
    },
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
