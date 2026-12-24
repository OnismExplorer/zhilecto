"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Select } from "@/components/ui/select";

/** Verdict and language of the submissions listed; they are part of the address, like the range. */
export function SubmissionFilters({ params, verdicts, languages }: { params: Record<string, string>; verdicts: { value: string; label: string }[]; languages: { value: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (key: string, value: string) => {
    const next = new URLSearchParams({ ...params, [key]: value });
    for (const [k, v] of [...next]) if (!v) next.delete(k);
    start(() => router.replace(`/insights/coding?${next}`, { scroll: false }));
  };
  return (
    <div className="flex gap-2" aria-busy={pending}>
      <Select aria-label="判题结果" value={params.verdict ?? ""} onChange={(e) => set("verdict", e.target.value)} className="h-9! w-32! text-sm!">
        <option value="">全部结果</option>
        {verdicts.map((v) => (
          <option key={v.value} value={v.value}>
            {v.label}
          </option>
        ))}
      </Select>
      {languages.length > 1 && (
        <Select aria-label="语言" value={params.language ?? ""} onChange={(e) => set("language", e.target.value)} className="h-9! w-32! text-sm!">
          <option value="">全部语言</option>
          {languages.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}
