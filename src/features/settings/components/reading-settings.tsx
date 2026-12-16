"use client";

import { Segmented } from "@/components/ui/choice";
import { useState } from "react";
import { Markdown } from "@/components/markdown";
import { applyReading, DEFAULT_READING, READING_OPTIONS, type Reading } from "@/lib/reading";

const LABEL: Record<keyof Reading, string> = { size: "字号", leading: "行距", width: "正文宽度", font: "字体", code: "代码块" };

const SAMPLE = `**强缓存**命中时浏览器直接使用本地副本，不会请求服务器；**协商缓存**需要带上 \`If-None-Match\` 去验证。

\`\`\`http
Cache-Control: public, max-age=31536000, immutable
\`\`\``;


/** Changes apply immediately on this device (cookie); the account is not affected. */
export function ReadingSettings({ initial }: { initial: Reading }) {
  const [r, setR] = useState(initial);
  const set = (next: Reading) => {
    setR(next);
    applyReading(next);
  };
  return (
    <div className="space-y-5">
      {(Object.keys(READING_OPTIONS) as (keyof Reading)[]).map((key) => (
        <div key={key} className="flex flex-wrap items-center gap-3">
          <span className="w-16 shrink-0 text-sm text-ink-3">{LABEL[key]}</span>
          <Segmented
            aria-label={LABEL[key]}
            size="sm"
            value={r[key] as string}
            onChange={(value) => set({ ...r, [key]: value })}
            options={Object.entries(READING_OPTIONS[key]).map(([value, label]) => ({ value, label }))}
          />
        </div>
      ))}
      <div className="rounded-xl border border-line bg-paper/60 p-4">
        <div className="mb-2 text-xs text-ink-3">预览</div>
        <div className="reading-measure">
          <Markdown>{SAMPLE}</Markdown>
        </div>
      </div>
      <button type="button" onClick={() => set(DEFAULT_READING)} className="text-sm text-ink-3 underline-offset-4 hover:text-ink hover:underline">
        恢复默认
      </button>
    </div>
  );
}
