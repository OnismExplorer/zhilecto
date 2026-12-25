"use client";

import { clsx } from "clsx";
import { ArrowLeftRight, Check, Copy, Expand, Maximize2, Minus, MoveUpRight, PencilRuler, Plus, Redo2, Scan, Trash2, Undo2 } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { Portal, useFocusTrap, useIsCompact, useScrollLock } from "@/components/ui/overlay";
import { Tooltip } from "@/components/ui/tooltip";
import {
  addNode, BOARD_LIMITS, bounds, canLink, carried, changeEdge, connect, duplicate, edgeLine, edgePath, GRID, isEmptyBoard, KIND_LABEL, moveNodes, nameOf, NODE_KINDS, nodeAt, rectOf, remove, rename, resizeGroup,
  type Board as BoardData, type NodeKind, type Point,
} from "@/lib/design-board";
import { BoardPicture, boardSummary, EdgeShape, KIND_ICON, nodeName, NodeShape } from "./board-shapes";

/** Board to screen: screen = board × k + (x, y). */
type View = { x: number; y: number; k: number };
type Size = { w: number; h: number };
const ZOOM = { min: 0.25, max: 2 };
const clampZoom = (k: number) => Math.max(ZOOM.min, Math.min(ZOOM.max, k));

/** Everything in view, at most at its own size. */
function fitView(board: BoardData, size: Size): View {
  if (isEmptyBoard(board)) return { x: size.w / 2, y: size.h / 2, k: 1 };
  const b = bounds(board);
  const k = Math.max(ZOOM.min, Math.min(1, size.w / b.w, size.h / b.h));
  return { x: size.w / 2 - (b.x + b.w / 2) * k, y: size.h / 2 - (b.y + b.h / 2) * k, k };
}

const zoomAt = (v: View, p: Point, k: number): View => ({ k, x: p.x - ((p.x - v.x) * k) / v.k, y: p.y - ((p.y - v.y) * k) / v.k });

type Gesture = { start: Point; view: View; item: string | null; handle: "link" | "resize" | null; moved: boolean; mode: "pan" | "move" | "link" | "resize"; ids: Set<string>; touch: boolean };
type Preview = { mode: "move"; ids: Set<string>; dx: number; dy: number } | { mode: "link"; from: string; to: Point } | { mode: "resize"; id: string; w: number; h: number };

/**
 * The board of a 系统设计题: components are added from the row of kinds, dragged into place and
 * connected (drag the dot on a component's edge, or 连线 and then the other component). Mouse,
 * touch (drag, pinch) and keyboard all work. On phones the page shows a still picture and the
 * board opens over the whole screen; elsewhere it is edited in place, full screen on request.
 * `readOnly`: the picture, opened to look closer.
 */
export function Board({ value, onChange, readOnly = false, label = "架构图", id, className, invalid }: { value: BoardData; onChange?: (b: BoardData) => void; readOnly?: boolean; label?: string; id?: string; className?: string; invalid?: boolean }) {
  const compact = useIsCompact();
  const [full, setFull] = useState(false);
  const [history, setHistory] = useState<{ past: BoardData[]; future: BoardData[]; key: string | null }>({ past: [], future: [], key: null });
  const panel = useRef<HTMLDivElement>(null);
  useScrollLock(full);
  useFocusTrap(panel, full);

  /** `key`: changes with the same key in a row (typing a name, nudging with the arrows) are one step to undo. */
  const change = (next: BoardData, key: string | null = null) => {
    if (next === value || !onChange) return;
    setHistory((h) => ({ past: key && key === h.key ? h.past : [...h.past.slice(-99), value], future: [], key }));
    onChange(next);
  };
  const undo = () => {
    const last = history.past.at(-1);
    if (!last) return;
    setHistory((h) => ({ past: h.past.slice(0, -1), future: [value, ...h.future], key: null }));
    onChange?.(last);
  };
  const redo = () => {
    const [next, ...future] = history.future;
    if (!next) return;
    setHistory((h) => ({ past: [...h.past, value], future, key: null }));
    onChange?.(next);
  };

  const surface = (
    <Surface
      key={String(full)}
      value={value}
      change={change}
      readOnly={readOnly}
      label={label}
      full={full}
      onClose={() => setFull(false)}
      onExpand={() => setFull(true)}
      undo={history.past.length ? undo : null}
      redo={history.future.length ? redo : null}
    />
  );
  const empty = isEmptyBoard(value);

  return (
    <div id={id} className={className} data-no-swipe>
      {readOnly || compact ? (
        <div className={clsx("relative overflow-hidden rounded-2xl border bg-surface-2", invalid ? "border-again" : "border-line")}>
          {empty ? (
            <p className="px-4 pt-7 pb-3 text-center text-sm text-ink-3">{readOnly ? "没有画图" : "用组件和连线画出你的方案"}</p>
          ) : (
            <div className="p-3 sm:p-4">
              {readOnly && <p className="mb-2 text-xs font-medium text-ink-3">{label}</p>}
              <BoardPicture board={value} className="max-h-[420px]" />
            </div>
          )}
          {!(readOnly && empty) && (
            <div className={clsx("flex justify-center px-3 pb-3", empty && "pb-7")}>
              <Button type="button" size="sm" variant={readOnly ? "ghost" : "soft"} onClick={() => setFull(true)}>
                {readOnly ? <Expand className="size-4" aria-hidden="true" /> : <PencilRuler className="size-4" aria-hidden="true" />}
                {readOnly ? "放大查看" : empty ? "打开画板" : "继续编辑"}
              </Button>
            </div>
          )}
        </div>
      ) : full ? (
        <p className="rounded-2xl border border-dashed border-line-strong px-4 py-10 text-center text-sm text-ink-3">正在全屏编辑</p>
      ) : (
        <div className={clsx("overflow-hidden rounded-2xl border bg-surface shadow-soft", invalid ? "border-again" : "border-line")}>{surface}</div>
      )}
      {full && (
        <Portal>
          <div ref={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} data-no-swipe className="fixed inset-0 z-[60] flex animate-reveal flex-col bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none">
            {surface}
          </div>
        </Portal>
      )}
    </div>
  );
}

const toolClass = "size-10 shrink-0 items-center justify-center rounded-xl text-ink-2 transition-colors hover:bg-wash-2 hover:text-ink disabled:pointer-events-none disabled:opacity-35";

function Tool({ label, hint, onClick, disabled, pressed, danger, className, children }: { label: string; hint?: string; onClick: () => void; disabled?: boolean; pressed?: boolean; danger?: boolean; className?: string; children: ReactNode }) {
  return (
    <Tooltip content={hint ? `${label}（${hint}）` : label} describes={false} touch={false}>
      <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick} className={clsx(toolClass, !className?.includes("hidden") && "inline-flex", pressed && "bg-pine-soft text-pine", danger && "hover:bg-again-soft hover:text-again", className)}>
        {children}
      </button>
    </Tooltip>
  );
}

function Surface({
  value,
  change,
  readOnly,
  label,
  full,
  onClose,
  onExpand,
  undo,
  redo,
}: {
  value: BoardData;
  change: (b: BoardData, key?: string | null) => void;
  readOnly: boolean;
  label: string;
  full: boolean;
  onClose: () => void;
  onExpand: () => void;
  undo: (() => void) | null;
  redo: (() => void) | null;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const name = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  /** null: fitted to what is on the board, until it is moved, zoomed or changed. */
  const [moved, setView] = useState<View | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const pinch = useRef<{ distance: number; middle: Point; view: View } | null>(null);
  const lastTap = useRef<{ item: string; at: number } | null>(null);

  useLayoutEffect(() => {
    const el = svg.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth || el.getBoundingClientRect().width, h: el.clientHeight || el.getBoundingClientRect().height });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const view = moved ?? fitView(value, size ?? { w: 0, h: 0 });
  // What is drawn: the board, with the drag under way.
  const board = preview?.mode === "move" ? moveNodes(value, preview.ids, preview.dx, preview.dy) : preview?.mode === "resize" ? resizeGroup(value, preview.id, preview.w, preview.h) : value;
  const node = board.nodes.find((n) => n.id === selected) ?? null;
  const edge = board.edges.find((e) => e.id === selected) ?? null;
  const from = value.nodes.find((n) => n.id === (preview?.mode === "link" ? preview.from : linking)) ?? null;
  const target = preview?.mode === "link" ? nodeAt(value, preview.to) : null;

  const at = (p: Point): Point => {
    const box = svg.current!.getBoundingClientRect();
    return { x: p.x - box.left, y: p.y - box.top };
  };
  const toBoard = (p: Point): Point => {
    const s = at(p);
    return { x: (s.x - view.x) / view.k, y: (s.y - view.y) / view.k };
  };

  /** Every change keeps the view where it is (it is fitted only until then). */
  const apply = (next: BoardData, key: string | null = null) => {
    setView(view);
    setNotice(null);
    change(next, key);
  };
  const select = (item: string | null) => {
    setSelected(item);
    setNotice(null);
  };

  function add(kind: NodeKind) {
    if (value.nodes.length >= BOARD_LIMITS.nodes) return setNotice(`一张图最多 ${BOARD_LIMITS.nodes} 个组件`);
    if (!size) return;
    const next = addNode(value, kind, { x: -view.x / view.k, y: -view.y / view.k, w: size.w / view.k, h: size.h / view.k }, kind === "group" ? null : selected);
    apply(next.board);
    setSelected(next.id);
    setLinking(null);
    reveal(next.board, next.id);
  }

  /** Brings a component that lies outside into view. */
  function reveal(b: BoardData, item: string) {
    const n = b.nodes.find((x) => x.id === item);
    if (!n || !size) return;
    const r = rectOf(n);
    const shift = (start: number, length: number, room: number) => (length > room - 32 || start < 16 ? 16 - start : start + length > room - 16 ? room - 16 - start - length : 0);
    setView({ ...view, x: view.x + shift(r.x * view.k + view.x, r.w * view.k, size.w), y: view.y + shift(r.y * view.k + view.y, r.h * view.k, size.h) });
  }

  function link(a: string, b: string) {
    const known = value.edges.some((e) => e.from === a && e.to === b);
    if (!known && value.edges.length >= BOARD_LIMITS.edges) return setNotice(`一张图最多 ${BOARD_LIMITS.edges} 条连线`);
    const next = connect(value, a, b);
    if (!next) return;
    apply(next.board);
    setSelected(next.id);
    setLinking(null);
  }

  function erase() {
    if (!selected) return;
    apply(remove(value, selected));
    setSelected(null);
    svg.current?.focus({ preventScroll: true });
  }

  function copy() {
    if (!node) return;
    if (value.nodes.length >= BOARD_LIMITS.nodes) return setNotice(`一张图最多 ${BOARD_LIMITS.nodes} 个组件`);
    const next = duplicate(value, node.id);
    if (!next) return;
    apply(next.board);
    setSelected(next.id);
    reveal(next.board, next.id);
  }

  const zoom = (factor: number) => size && setView(zoomAt(view, { x: size.w / 2, y: size.h / 2 }, clampZoom(view.k * factor)));

  /** A tap: ends a connection being made, otherwise selects; twice on the same item edits its name. */
  function tap(item: string | null, time: number) {
    if (linking) {
      const to = value.nodes.find((n) => n.id === item);
      if (to && to.id !== linking && canLink(to.kind)) return link(linking, to.id);
      if (!to) setLinking(null);
      return;
    }
    if (item && lastTap.current?.item === item && time - lastTap.current.at < 400 && !readOnly) name.current?.focus();
    lastTap.current = item ? { item, at: time } : null;
    select(item);
  }

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, middle: at({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), view };
    gesture.current = null;
    setPreview(null);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button > 1 || pointers.current.size >= 2) return;
    const p = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) return startPinch();
    const on = e.target as Element;
    const handle = (on.closest("[data-handle]")?.getAttribute("data-handle") ?? null) as Gesture["handle"];
    const item = handle ? selected : (on.closest("[data-item]")?.getAttribute("data-item") ?? null);
    const n = value.nodes.find((x) => x.id === item);
    // A group is moved once it is selected; until then dragging inside it moves the view.
    const grab = !readOnly && !linking && !!n && e.button === 0 && (n.kind !== "group" || selected === n.id);
    gesture.current = { start: p, view, item, handle, moved: false, mode: handle ?? (grab ? "move" : "pan"), ids: grab && n ? carried(value, n.id) : new Set(), touch: e.pointerType !== "mouse" };
    // After the target is read: from here on events go to the board, also outside it.
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, p);
    if (pinch.current) {
      const [a, b] = [...pointers.current.values()];
      if (!b) return;
      const { distance, middle, view: v } = pinch.current;
      const now = at({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const z = zoomAt(v, middle, clampZoom((v.k * Math.hypot(a.x - b.x, a.y - b.y)) / distance));
      return setView({ ...z, x: z.x + now.x - middle.x, y: z.y + now.y - middle.y });
    }
    const g = gesture.current;
    if (!g) return;
    const dx = p.x - g.start.x, dy = p.y - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) < (g.touch ? 8 : 4)) return;
    if (!g.moved && g.mode === "move" && g.item) select(g.item);
    g.moved = true;
    if (g.mode === "pan") setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy });
    else if (g.mode === "move") setPreview({ mode: "move", ids: g.ids, dx: dx / view.k, dy: dy / view.k });
    else if (g.mode === "link" && g.item) setPreview({ mode: "link", from: g.item, to: toBoard(p) });
    else if (g.item) {
      const n = value.nodes.find((x) => x.id === g.item);
      if (n) setPreview({ mode: "resize", id: n.id, w: rectOf(n).w + dx / view.k, h: rectOf(n).h + dy / view.k });
    }
  };

  const onPointerEnd = (e: React.PointerEvent, cancelled = false) => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pinch.current) {
      // The finger still down goes on moving the view.
      const rest = [...pointers.current.values()][0];
      pinch.current = null;
      if (rest) gesture.current = { start: rest, view, item: null, handle: null, moved: true, mode: "pan", ids: new Set(), touch: true };
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    setPreview(null);
    if (!g || cancelled) return;
    if (!g.moved) return tap(g.item, e.timeStamp);
    if (preview?.mode === "link") {
      if (target && canLink(target.kind)) link(preview.from, target.id);
    } else if (preview) apply(board);
  };

  // The wheel moves the full-screen board and, with Ctrl / ⌘ (or a trackpad pinch), zooms it;
  // in the page a plain wheel keeps scrolling the page.
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    wheel.current = (e) => {
      const pinching = e.ctrlKey || e.metaKey;
      if (!pinching && !full) return;
      e.preventDefault();
      if (pinching) setView(zoomAt(view, at({ x: e.clientX, y: e.clientY }), clampZoom(view.k * Math.exp(-e.deltaY * 0.0022 * (e.deltaMode ? 16 : 1)))));
      else setView({ ...view, x: view.x - (e.shiftKey ? e.deltaY : e.deltaX), y: view.y - (e.shiftKey ? 0 : e.deltaY) });
    };
  });
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const on = (e: WheelEvent) => wheel.current(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const typing = (e.target as HTMLElement).matches("input, textarea");
    const onBoard = !!svg.current?.contains(e.target as Node);
    const command = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    // The page's own shortcuts (next question, submit…) are not meant while drawing.
    if (e.key !== "Tab" && (!command || ["z", "y", "d"].includes(key))) e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      if (linking) setLinking(null);
      else if (typing) svg.current?.focus({ preventScroll: true });
      else if (selected && !readOnly) select(null);
      else if (full) onClose();
      else return;
      return e.preventDefault();
    }
    if (typing) {
      if (e.key === "Enter" && (e.target as HTMLElement).matches("input")) {
        e.preventDefault();
        svg.current?.focus({ preventScroll: true });
      }
      return;
    }
    if (readOnly) return;
    if (command) {
      const act = key === "z" ? (e.shiftKey ? redo : undo) : key === "y" ? redo : key === "d" ? copy : null;
      if (key === "z" || key === "y" || key === "d") e.preventDefault();
      return act?.();
    }
    if (!onBoard) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrow) {
      e.preventDefault();
      const step = e.shiftKey ? 5 * GRID : GRID;
      if (node) apply(moveNodes(value, carried(value, node.id), arrow[0] * step, arrow[1] * step), `move:${node.id}`);
      else setView({ ...view, x: view.x - arrow[0] * 40, y: view.y - arrow[1] * 40 });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      erase();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const item = (e.target as Element).getAttribute("data-item");
      if (linking) tap(item, e.timeStamp);
      else if (item && item === selected) name.current?.focus();
      else if (item) select(item);
    } else if (key === "c" && node && canLink(node.kind)) setLinking(node.id);
  };

  const itemProps = (item: string, text: string) => ({
    "data-item": item,
    role: "button",
    tabIndex: readOnly ? undefined : 0,
    "aria-label": text,
    "aria-pressed": selected === item,
    // Reached with Tab: selected, so its name and actions show.
    onFocus: () => {
      if (!gesture.current && !linking && !readOnly) select(item);
    },
    className: "outline-none",
  });
  const nodeProps = (n: BoardData["nodes"][number]) => ({ ...itemProps(n.id, nodeName(n)), style: { cursor: readOnly ? undefined : linking ? (canLink(n.kind) && n.id !== linking ? "crosshair" : "not-allowed") : n.kind === "group" && selected !== n.id ? "pointer" : "move" } });
  const sorted = { groups: board.nodes.filter((n) => n.kind === "group"), others: board.nodes.filter((n) => n.kind !== "group") };
  const ends = edge && [edge.from, edge.to].map((x) => nameOf(board.nodes.find((n) => n.id === x)!));

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <div className="flex items-center gap-0.5 border-b border-line px-2 py-1.5 sm:px-3">
        <span className="min-w-0 truncate px-1.5 text-sm font-semibold text-ink">{label}</span>
        <span className="tabular mr-auto hidden shrink-0 text-xs text-ink-3 sm:inline" role="status">
          {isEmptyBoard(value) ? "" : boardSummary(value)}
        </span>
        <span className="ml-auto sm:hidden" />
        {!readOnly && (
          <>
            <Tool label="撤销" hint="Ctrl Z" onClick={() => undo?.()} disabled={!undo}>
              <Undo2 className="size-[18px]" aria-hidden="true" />
            </Tool>
            <Tool label="重做" hint="Ctrl Shift Z" onClick={() => redo?.()} disabled={!redo}>
              <Redo2 className="size-[18px]" aria-hidden="true" />
            </Tool>
          </>
        )}
        <Tool label="缩小" onClick={() => zoom(1 / 1.25)} disabled={view.k <= ZOOM.min} className="hidden sm:inline-flex">
          <Minus className="size-[18px]" aria-hidden="true" />
        </Tool>
        <span className="tabular hidden w-10 text-center text-xs text-ink-3 sm:inline">{Math.round(view.k * 100)}%</span>
        <Tool label="放大" onClick={() => zoom(1.25)} disabled={view.k >= ZOOM.max} className="hidden sm:inline-flex">
          <Plus className="size-[18px]" aria-hidden="true" />
        </Tool>
        <Tool label="看到全图" onClick={() => setView(null)}>
          <Scan className="size-[18px]" aria-hidden="true" />
        </Tool>
        {full ? (
          <Button type="button" size="sm" variant={readOnly ? "secondary" : "primary"} onClick={onClose} className="ml-1.5">
            {readOnly ? (
              "关闭"
            ) : (
              <>
                <Check className="size-4" aria-hidden="true" />
                完成
              </>
            )}
          </Button>
        ) : (
          <Tool label="全屏编辑" onClick={onExpand}>
            <Maximize2 className="size-[18px]" aria-hidden="true" />
          </Tool>
        )}
      </div>

      {!readOnly && (
        <div className="flex min-h-[60px] items-center gap-1.5 border-b border-line bg-surface-2 px-3 py-2" aria-label="选中的内容" role="group">
          {linking && from ? (
            <>
              <p className="min-w-0 flex-1 text-sm text-ink-2" role="status">
                从「{nameOf(from)}」连出：点选另一个组件
              </p>
              <Button type="button" size="sm" variant="ghost" onClick={() => setLinking(null)}>
                取消
              </Button>
            </>
          ) : node ? (
            <>
              <div className="min-w-0 flex-1">
                {node.kind === "note" ? (
                  <Textarea ref={name} key={node.id} rows={1} showCount={false} maxLength={BOARD_LIMITS.note} value={node.label} onChange={(e) => apply(rename(value, node.id, e.target.value), `name:${node.id}`)} placeholder="写下假设、数据量或取舍…" aria-label="便签内容" className="max-h-24! py-2.5! text-sm" />
                ) : (
                  <Input ref={name} key={node.id} showCount={false} maxLength={BOARD_LIMITS.label} value={node.label} onChange={(e) => apply(rename(value, node.id, e.target.value), `name:${node.id}`)} placeholder={`${KIND_LABEL[node.kind]}名称`} aria-label={`${KIND_LABEL[node.kind]}名称`} />
                )}
              </div>
              {canLink(node.kind) && (
                <Button type="button" size="sm" variant="soft" className="h-10 px-3" onClick={() => setLinking(node.id)}>
                  <MoveUpRight className="size-4" aria-hidden="true" />
                  连线
                </Button>
              )}
              <Tool label="复制" hint="Ctrl D" onClick={copy}>
                <Copy className="size-[18px]" aria-hidden="true" />
              </Tool>
              <Tool label="删除" hint="Delete" onClick={erase} danger>
                <Trash2 className="size-[18px]" aria-hidden="true" />
              </Tool>
            </>
          ) : edge && ends ? (
            <>
              <span className="hidden max-w-56 shrink-0 truncate text-sm text-ink-3 md:inline">
                {ends[0]} → {ends[1]}
              </span>
              <div className="min-w-0 flex-1">
                <Input ref={name} key={edge.id} showCount={false} maxLength={BOARD_LIMITS.label} value={edge.label} onChange={(e) => apply(rename(value, edge.id, e.target.value), `name:${edge.id}`)} placeholder="说明，如：HTTP、写入订单" aria-label={`连线说明：${ends[0]} 到 ${ends[1]}`} />
              </div>
              <Button type="button" size="sm" variant={edge.async ? "soft" : "ghost"} className="h-10 px-3" aria-pressed={!!edge.async} onClick={() => apply(changeEdge(value, edge.id, { async: !edge.async }))}>
                {edge.async && <Check className="size-4" aria-hidden="true" />}
                异步
              </Button>
              <Tool label="调转方向" onClick={() => apply(changeEdge(value, edge.id, { reverse: true }))}>
                <ArrowLeftRight className="size-[18px]" aria-hidden="true" />
              </Tool>
              <Tool label="删除" hint="Delete" onClick={erase} danger>
                <Trash2 className="size-[18px]" aria-hidden="true" />
              </Tool>
            </>
          ) : (
            <p className={clsx("text-sm", notice ? "text-again" : "text-ink-3")} role={notice ? "alert" : undefined}>
              {notice ?? (isEmptyBoard(value) ? "点选一种组件，把它放到画板上" : "点选组件或连线可以改名、连线和删除；拖动空白处移动画面")}
            </p>
          )}
        </div>
      )}

      <svg
        ref={svg}
        tabIndex={0}
        data-autofocus={full ? "" : undefined}
        role="group"
        aria-label={`${label}画板`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerEnd(e)}
        onPointerCancel={(e) => onPointerEnd(e, true)}
        className={clsx("block w-full touch-none select-none bg-surface-2 outline-none [-webkit-tap-highlight-color:transparent] focus-visible:shadow-[inset_0_0_0_2px_var(--focus)]", full ? "min-h-0 flex-1" : "h-[400px] lg:h-[440px]", linking || preview?.mode === "link" ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing")}
      >
        {size && (
          <>
            <Dots view={view} size={size} />
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {sorted.groups.map((n) => (
                <g key={n.id} {...nodeProps(n)}>
                  <NodeShape node={n} ring={n.id === selected} />
                </g>
              ))}
              {board.edges.map((e) => (
                <EdgeItem key={e.id} board={board} edge={e} selected={e.id === selected} props={itemProps(e.id, `连线 ${nameOf(board.nodes.find((n) => n.id === e.from)!)} 到 ${nameOf(board.nodes.find((n) => n.id === e.to)!)}${e.label ? `：${e.label}` : ""}`)} />
              ))}
              {sorted.others.map((n) => (
                <g key={n.id} {...nodeProps(n)}>
                  <title>{nodeName(n)}</title>
                  <NodeShape node={n} ring={n.id === selected || n.id === linking || (target?.id === n.id && canLink(n.kind) && n.id !== from?.id)} />
                </g>
              ))}
              {preview?.mode === "link" && from && <line x1={rectOf(from).x + rectOf(from).w + 4} y1={rectOf(from).y + rectOf(from).h / 2} x2={preview.to.x} y2={preview.to.y} className="pointer-events-none stroke-pine" strokeWidth={2} strokeDasharray="5 5" />}
              {!readOnly && !linking && node && canLink(node.kind) && preview?.mode !== "move" && (
                <g data-handle="link" style={{ cursor: "crosshair" }}>
                  <title>拖到另一个组件上连线</title>
                  <circle cx={rectOf(node).x + rectOf(node).w + 4} cy={rectOf(node).y + rectOf(node).h / 2} r={18 / Math.min(1, view.k)} fill="transparent" />
                  <circle cx={rectOf(node).x + rectOf(node).w + 4} cy={rectOf(node).y + rectOf(node).h / 2} r={7} className="fill-pine stroke-surface" strokeWidth={2} />
                </g>
              )}
              {!readOnly && node?.kind === "group" && (
                <g data-handle="resize" style={{ cursor: "nwse-resize" }}>
                  <title>拖动调整分组大小</title>
                  <circle cx={rectOf(node).x + rectOf(node).w} cy={rectOf(node).y + rectOf(node).h} r={20 / Math.min(1, view.k)} fill="transparent" />
                  <rect x={rectOf(node).x + rectOf(node).w - 6} y={rectOf(node).y + rectOf(node).h - 6} width={12} height={12} rx={4} className="fill-pine stroke-surface" strokeWidth={2} />
                </g>
              )}
            </g>
          </>
        )}
      </svg>

      {!readOnly && (
        <div className="grid grid-cols-5 gap-1 border-t border-line bg-surface p-1.5 sm:grid-cols-10 sm:px-2" role="group" aria-label="添加组件">
          {NODE_KINDS.map((kind) => {
            const Icon = KIND_ICON[kind];
            return (
              <button key={kind} type="button" onClick={() => add(kind)} aria-label={`添加${KIND_LABEL[kind]}`} className="zl-press flex h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-xs text-ink-2 transition-colors hover:bg-wash-2 hover:text-ink">
                <Icon className="size-[18px]" aria-hidden="true" />
                {KIND_LABEL[kind]}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function EdgeItem({ board, edge, selected, props }: { board: BoardData; edge: BoardData["edges"][number]; selected: boolean; props: React.SVGProps<SVGGElement> }) {
  const line = edgeLine(board, edge);
  if (!line) return null;
  return (
    <g {...props} style={{ cursor: "pointer" }}>
      {/* Wide enough to hit with a finger. */}
      <path d={edgePath(line)} fill="none" stroke="transparent" strokeWidth={22} />
      <EdgeShape board={board} edge={edge} selected={selected} />
    </g>
  );
}

/** The dotted ground, moving with the view. */
function Dots({ view, size }: { view: View; size: Size }) {
  const step = GRID * 3 * view.k * (view.k < 0.6 ? 2 : 1);
  const id = useId();
  return (
    <>
      <pattern id={id} x={view.x % step} y={view.y % step} width={step} height={step} patternUnits="userSpaceOnUse">
        <circle cx={1} cy={1} r={1} className="fill-line-strong" />
      </pattern>
      <rect width={size.w} height={size.h} fill={`url(#${id})`} />
    </>
  );
}
