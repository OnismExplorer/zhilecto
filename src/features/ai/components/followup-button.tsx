"use client";

import { Sparkles, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { aiFollowupAction, aiSimilarQuestionsAction } from "../actions";

/** Asks the AI for interviewer-style follow-ups; the result waits in the drafts inbox. */
export function FollowupButton({ questionId }: { questionId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        loading={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await callAction(() => aiFollowupAction(questionId));
            if (res.ok) router.push(`/manage/ai#draft-${res.data.draftId}`);
            else setError(res.message);
          })
        }
      >
        <Sparkles className="size-4" aria-hidden="true" />
        AI 追问
      </Button>
      {error && <span role="alert" className="text-xs text-again">{error}</span>}
    </span>
  );
}

/** 举一反三 from the question page: three new questions on the same point, into the drafts inbox. */
export function SimilarButton({ questionId }: { questionId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        loading={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await callAction(() => aiSimilarQuestionsAction(questionId, 3));
            if (res.ok) router.push(`/manage/ai#draft-${res.data.draftId}`);
            else setError(res.message);
          })
        }
      >
        <Wand2 className="size-4" aria-hidden="true" />
        举一反三
      </Button>
      {error && <span role="alert" className="text-xs text-again">{error}</span>}
    </span>
  );
}
