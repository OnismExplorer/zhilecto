"use client";

import { clsx } from "clsx";
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveSidebarAction } from "@/features/settings/sidebar-actions";
import { useDragOrder } from "@/lib/motion/drag-order";
import { callAction } from "@/lib/result";
import { arrange, EMPTY_LAYOUT, isDefaultLayout, parseSidebar, type SidebarLayout } from "@/lib/sidebar";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { SIDEBAR_GROUPS, type SidebarGroup } from "./sidebar-items";

/**
 * The sidebar's arrangement: changes show at once and are saved behind them, one save at a time
 * (the latest wins); a failed save goes back to what the server last had.
 */
export function useSidebarLayout(server: SidebarLayout) {
  const toast = useToast();
  const [layout, setLayout] = useState(server);
  const [busy, setBusy] = useState(false);
  /** Values sent from here that the server has yet to show back. */
  const [sent, setSent] = useState<string[]>([]);
  const serverKey = JSON.stringify(server);
  const [seen, setSeen] = useState(serverKey);
  // The server's value changed: our own save coming back, maybe an earlier one than what shows
  // now, or a change from another computer, which this page follows.
  if (seen !== serverKey) {
    setSeen(serverKey);
    if (serverKey === JSON.stringify(layout)) setSent([]);
    else if (!busy && !sent.includes(serverKey)) setLayout(server);
  }
  const queue = useRef<{ running: boolean; next: SidebarLayout | null; saved: SidebarLayout }>({ running: false, next: null, saved: server });
  useEffect(() => {
    if (!queue.current.running) queue.current.saved = parseSidebar(serverKey);
  }, [serverKey]);

  const change = useCallback(
    async (next: SidebarLayout) => {
      setLayout(next);
      const q = queue.current;
      q.next = next;
      if (q.running) return;
      q.running = true;
      setBusy(true);
      while (q.next) {
        const sending: SidebarLayout = q.next;
        q.next = null;
        setSent((l) => [...l, JSON.stringify(sending)]);
        const res = await callAction(() => saveSidebarAction(sending));
        if (res.ok) q.saved = sending;
        else if (!q.next) {
          setLayout(q.saved);
          toast({ tone: "error", title: "侧边栏没有保存", description: res.message, key: "sidebar" });
        }
      }
      q.running = false;
      setBusy(false);
    },
    [toast],
  );
  return [layout, change] as const;
}

function GroupEditor({ group, layout, onChange }: { group: SidebarGroup; layout: SidebarLayout; onChange: (l: SidebarLayout) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const items = arrange(group.items, layout.order);
  const ids = items.map((i) => i.href);
  const setOrder = (next: string[]) => {
    const others = layout.order.filter((h) => !ids.includes(h));
    const usual = group.items.every((i, n) => i.href === next[n]);
    onChange({ ...layout, order: usual ? others : [...others, ...next] });
  };
  const { dragging, move, handle, onKeyDown } = useDragOrder(list, ids, setOrder);
  const toggle = (href: string, show: boolean) => onChange({ ...layout, hidden: show ? layout.hidden.filter((h) => h !== href) : [...layout.hidden, href] });
  return (
    <section aria-label={group.label ?? "常用"}>
      <h3 className="mb-1.5 text-xs font-medium text-ink-3">{group.label ?? "常用"}</h3>
      <ul ref={list} className="rounded-2xl border border-line bg-surface">
        {items.map(({ href, label, icon: Icon, fixed }, i) => {
          const shown = !layout.hidden.includes(href);
          return (
            <li
              key={href}
              data-flip={href}
              data-dragging={dragging === href || undefined}
              tabIndex={0}
              aria-label={`${label}，第 ${i + 1} 位`}
              onKeyDown={(e) => onKeyDown(e, i)}
              className="relative flex h-11 items-center gap-2 rounded-2xl bg-surface pr-1.5 pl-1.5 outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-pine/50 data-dragging:z-2 data-dragging:shadow-float"
            >
              <span className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2" {...handle(href)} aria-hidden="true">
                <GripVertical className="size-4" />
              </span>
              <Icon className={clsx("size-[18px] shrink-0 transition-opacity", shown ? "text-ink-2" : "text-ink-3 opacity-50")} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                {fixed ? (
                  <div className="flex items-center justify-between gap-4 text-sm">
                    <span className="font-medium">{label}</span>
                    <span className="text-xs text-ink-3">始终显示</span>
                  </div>
                ) : (
                  <Switch checked={shown} onChange={(v) => toggle(href, v)} label={label} />
                )}
              </div>
              <span className="flex shrink-0">
                <button type="button" tabIndex={-1} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`上移：${label}`} className="flex size-8 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30">
                  <ArrowUp className="size-4" aria-hidden="true" />
                </button>
                <button type="button" tabIndex={-1} disabled={i === items.length - 1} onClick={() => move(i, i + 1)} aria-label={`下移：${label}`} className="flex size-8 items-center justify-center rounded-lg text-ink-3 hover:bg-wash-2 disabled:opacity-30">
                  <ArrowDown className="size-4" aria-hidden="true" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Which entries the sidebar shows, and in what order. The sidebar beside it changes along. */
export function SidebarCustomizer({ open, onClose, layout, onChange }: { open: boolean; onClose: () => void; layout: SidebarLayout; onChange: (l: SidebarLayout) => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="自定义侧边栏"
      description="拖动左侧手柄或用箭头调整顺序，关掉不常用的入口。隐藏的页面仍可从搜索（Ctrl / ⌘ K）进入。"
      footer={
        <>
          <Button variant="ghost" disabled={isDefaultLayout(layout)} onClick={() => onChange(EMPTY_LAYOUT)}>
            <RotateCcw className="size-4" aria-hidden="true" />
            恢复默认
          </Button>
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        </>
      }
    >
      <div className="space-y-5 pb-2">
        {SIDEBAR_GROUPS.map((g) => (
          <GroupEditor key={g.id} group={g} layout={layout} onChange={onChange} />
        ))}
      </div>
    </Dialog>
  );
}
