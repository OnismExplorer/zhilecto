"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DateRangeField, type DateRange } from "@/components/ui/date-field";
import { Select } from "@/components/ui/select";
import { toKey } from "@/lib/date-parse";
import { AUDIT_ACTIONS } from "../audit-labels";

/** Filters the log by action and by a range of days; the page follows once a range is complete. */
export function AuditFilter({ action, from, to }: { action: string; from: string; to: string }) {
  const router = useRouter();
  const [range, setRange] = useState<DateRange>({ start: from, end: to });
  const go = (next: { action: string; start: string; end: string }) => {
    const q = new URLSearchParams();
    if (next.action) q.set("action", next.action);
    if (next.start && next.end) {
      q.set("from", next.start);
      q.set("to", next.end);
    }
    const s = q.toString();
    router.push(s ? `/admin/audit?${s}` : "/admin/audit");
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateRangeField
        value={range}
        max={toKey(new Date())}
        onChange={(r) => {
          setRange(r);
          // A range takes effect when both ends are chosen; clearing it shows everything again.
          if ((r.start && r.end) || (!r.start && !r.end)) go({ action, ...r });
        }}
      />
      <Select aria-label="按操作筛选" value={action} clearable placeholder="全部操作" className="w-48" onChange={(e) => go({ action: e.target.value, ...range })}>
        <option value="">全部操作</option>
        {Object.entries(AUDIT_ACTIONS).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </Select>
    </div>
  );
}
