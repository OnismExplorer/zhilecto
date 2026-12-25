"use client";

import { Mic, Square } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { useRecorder } from "./use-recorder";

/** The interviewer's words appear as if typed (all at once with reduced motion). */
function Typed({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = setTimeout(() => setN(text.length), 0);
      return () => clearTimeout(t);
    }
    const id = setInterval(() => setN((v) => (v >= text.length ? (clearInterval(id), v) : v + 1)), 28);
    return () => clearInterval(id);
  }, [text]);
  return (
    <span>
      <span aria-hidden="true">{text.slice(0, n)}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** One exchange: a word on the answer before, the question, and the reply once there is one. */
export function Exchange({ label, remark, question, live, reply }: { label: string; remark?: string; question: string; /** Just asked: typed out. */ live: boolean; reply?: { text: string; skipped: boolean } }) {
  return (
    <li className="space-y-3">
      {remark && <p className="text-sm text-ink-3">{remark}</p>}
      <div className="max-w-[46rem] rounded-2xl rounded-tl-md border border-pine/20 bg-pine-soft/60 px-4 py-3 text-body leading-relaxed text-ink shadow-soft">
        <span className="mb-1 block text-2xs font-medium tracking-wide text-pine">面试官 · {label}</span>
        {live ? <Typed text={question} /> : question}
      </div>
      {reply && (
        <div className="ml-auto max-w-[40rem] rounded-2xl rounded-tr-md border border-line bg-surface px-4 py-3 text-body leading-relaxed break-words whitespace-pre-wrap text-ink-2">
          {reply.skipped ? <span className="text-ink-3">（跳过）</span> : reply.text}
        </div>
      )}
    </li>
  );
}

export function InterviewerThinking() {
  return (
    <li className="flex items-center gap-2 text-sm text-ink-3" role="status">
      <span className="zl-typing flex gap-1" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      面试官正在思考…
    </li>
  );
}

/** Speaking the reply: only the recognised words are kept. */
export function DictateControls({ rec, note }: { rec: ReturnType<typeof useRecorder>; note: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      {rec.state === "requesting" ? (
        <>
          <Button variant="secondary" loading disabled>
            正在请求麦克风
          </Button>
          <Button variant="ghost" onClick={rec.cancel}>
            取消
          </Button>
        </>
      ) : rec.state !== "recording" ? (
        <Button variant="secondary" onClick={() => void rec.start()}>
          <Mic className="size-4" aria-hidden="true" />
          口述回答
        </Button>
      ) : (
        <Button variant="danger" onClick={rec.stop}>
          <Square className="size-4 fill-current" aria-hidden="true" />
          停止
        </Button>
      )}
      <span className="text-xs text-ink-3">{note}</span>
    </div>
  );
}

/** Lists of short points side by side: what went well, what to add. */
export function PointLists({ lists }: { lists: { title: string; tone: string; items: ReactNode[] }[] }) {
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      {lists
        .filter((l) => l.items.length > 0)
        .map((l) => (
          <div key={l.title}>
            <h3 className={`mb-1.5 text-xs font-semibold ${l.tone}`}>{l.title}</h3>
            <ul className="space-y-1 text-sm leading-relaxed text-ink-2">
              {l.items.map((x, i) => (
                <li key={i}>· {x}</li>
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
}
