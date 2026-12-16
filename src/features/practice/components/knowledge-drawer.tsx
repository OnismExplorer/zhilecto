"use client";

import { clsx } from "clsx";
import { ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/markdown";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { callAction } from "@/lib/result";
import { getKnowledgeForDrawerAction } from "@/features/knowledge/actions";
import { scrollArea } from "@/components/ui/scroll-area";

type K = { id: string; title: string; summary: string; bodyMd: string; topicName: string | null };

/** Opens a knowledge item inside the practice context; closing returns to the same question. */
export function KnowledgeDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [data, setData] = useState<K | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    callAction(() => getKnowledgeForDrawerAction(id)).then((res) => {
      if (cancelled) return;
      if (res.ok) setData(res.data);
      else setError(res.message);
    });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-labelledby="kd-title">
      <button type="button" aria-label="关闭" className="absolute inset-0 bg-ink/25 animate-fade" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-3xl bg-surface shadow-float animate-reveal sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-[min(560px,92vw)] sm:rounded-none sm:rounded-l-3xl">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <span className="text-sm font-medium text-ink-3">关联知识</span>
          <Button ref={closeRef} variant="ghost" size="sm" onClick={onClose} className="h-11 px-3">
            <X className="size-5" aria-hidden="true" />
            返回题目
          </Button>
        </div>
        <div className={clsx("px-5 py-6 sm:px-8", scrollArea())}>
          {error ? (
            <Alert tone="error" actions={<Button
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setAttempt((a) => a + 1);
                  }}
                >
                  重试
                </Button>}>
              {error}
            </Alert>
          ) : !data ? (
            <div className="flex justify-center py-16 text-ink-3">
              <Spinner className="size-6" />
            </div>
          ) : (
            <article>
              {data.topicName && <Badge tone="pine">{data.topicName}</Badge>}
              <h2 id="kd-title" className="mt-3 text-heading font-semibold tracking-tight">
                {data.title}
              </h2>
              {data.summary && <p className="mt-2 text-body text-ink-2">{data.summary}</p>}
              <Markdown className="mt-6">{data.bodyMd}</Markdown>
              <Link
                href={`/knowledge/${data.id}`}
                target="_blank"
                className="mt-8 inline-flex items-center gap-1.5 text-sm text-pine hover:underline"
              >
                在新标签页打开
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Link>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
