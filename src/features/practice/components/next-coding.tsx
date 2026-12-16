"use client";

import { Code2 } from "lucide-react";
import { useEffect, useState } from "react";
import { callAction } from "@/lib/result";
import { nextCodingAction } from "../actions";
import type { NextCoding } from "../coding";
import { PracticeTheseButton } from "./practice-these";

const LEVEL_LABEL = { easy: "简单", medium: "中等", hard: "困难" } as const;

/** 接着练: after a session with coding questions, up to three similar ones not yet accepted. */
export function NextCodingSuggestions({ sessionId }: { sessionId: string }) {
  const [list, setList] = useState<NextCoding[]>([]);
  useEffect(() => {
    let live = true;
    void callAction(() => nextCodingAction(sessionId)).then((res) => {
      if (live && res.ok) setList(res.data);
    });
    return () => {
      live = false;
    };
  }, [sessionId]);
  if (!list.length) return null;
  return (
    <section aria-label="接着练同类编程题" className="mt-6 rounded-2xl border border-line bg-surface p-4">
      <h3 className="mb-2 flex items-center gap-1.5 text-meta font-semibold tracking-wide text-ink-2">
        <Code2 className="size-4 text-pine" aria-hidden="true" />
        接着练同类编程题
      </h3>
      <ul className="divide-y divide-line/70">
        {list.map((q) => (
          <li key={q.id} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{q.title}</span>
              <span className="text-xs text-ink-3">
                {LEVEL_LABEL[q.difficulty]} · {q.reason}
              </span>
            </span>
            <PracticeTheseButton questionIds={[q.id]} size="sm" variant="soft" label="练这道" />
          </li>
        ))}
      </ul>
    </section>
  );
}
