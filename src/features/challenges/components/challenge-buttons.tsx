"use client";

import { Copy, Play, Share2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { startChallengeAction } from "../actions";

export function StartChallengeButton({ week, track, label, primary = true }: { week: string; track: string; label: string; primary?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <Button
        variant={primary ? "primary" : "secondary"}
        size={primary ? "lg" : "sm"}
        loading={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await callAction(() => startChallengeAction(week, track));
            if (res.ok) router.push(`/exams/${res.data.examId}`);
            else setError(res.message);
          })
        }
      >
        {!pending && <Play className="size-4" aria-hidden="true" />}
        {label}
      </Button>
      {error && <span className="mt-2 text-sm text-again">{error}</span>}
    </span>
  );
}

/** Copies (or shares, on phones) the result: squares, score and time, no questions. */
export function ShareChallengeButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        try {
          if (typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
          else await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          /* dismissed, or no clipboard: nothing to do */
        }
      }}
    >
      {done ? <Copy className="size-4" aria-hidden="true" /> : <Share2 className="size-4" aria-hidden="true" />}
      {done ? "已复制" : "分享结果"}
    </Button>
  );
}
