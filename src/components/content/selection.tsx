"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/choice";

type Ctx = { ids: string[]; selected: Set<string>; toggle: (id: string, on: boolean) => void; setAll: (on: boolean) => void; clear: () => void };
const SelectionCtx = createContext<Ctx | null>(null);
export const useSelection = () => useContext(SelectionCtx)!;

/** Selection of items on the current page, for batch actions (questions, knowledge, the trash). */
export function SelectionProvider({ ids, children }: { ids: string[]; children: ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const value = useMemo<Ctx>(
    () => ({
      ids,
      selected,
      toggle: (id, on) =>
        setSelected((s) => {
          const n = new Set(s);
          if (on) n.add(id);
          else n.delete(id);
          return n;
        }),
      setAll: (on) => setSelected(on ? new Set(ids) : new Set()),
      clear: () => setSelected(new Set()),
    }),
    [ids, selected],
  );
  return <SelectionCtx.Provider value={value}>{children}</SelectionCtx.Provider>;
}

export function RowCheck({ id, label }: { id: string; label: string }) {
  const s = useSelection();
  return <Checkbox checked={s.selected.has(id)} onChange={(on) => s.toggle(id, on)} aria-label={`选择：${label}`} />;
}

export function SelectAllCheck({ unit = "道" }: { unit?: string }) {
  const s = useSelection();
  const all = s.ids.length > 0 && s.ids.every((i) => s.selected.has(i));
  return (
    <Checkbox
      size="sm"
      checked={all}
      indeterminate={!all && s.selected.size > 0}
      onChange={(on) => s.setAll(on)}
      label={<span className="text-xs text-ink-3">{s.selected.size ? `已选 ${s.selected.size} ${unit}` : `选择本页 ${s.ids.length} ${unit}`}</span>}
    />
  );
}
