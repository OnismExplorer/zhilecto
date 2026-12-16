"use client";

import { Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { resultCardAction, shareExamAction, sharePracticeAction } from "../actions";
import type { ShareCardData } from "../types";
import { ShareDialog } from "./share-card";

/** 分享成果 under a practice session's or an exam's result: previews the card, then shares it. */
export function ShareResultButton({ kind, id, className }: { kind: "practice" | "exam"; id: string; className?: string }) {
  const [data, setData] = useState<ShareCardData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        size="lg"
        className={className}
        loading={busy}
        onClick={async () => {
          setError(null);
          setBusy(true);
          const res = await callAction(() => resultCardAction(kind, id));
          setBusy(false);
          if (res.ok) setData(res.data);
          else setError(res.message);
        }}
      >
        <Share2 className="size-4" aria-hidden="true" />
        分享成果
      </Button>
      {error && <p className="text-center text-xs text-again">{error}</p>}
      {data && (
        <ShareDialog
          open
          onClose={() => setData(null)}
          data={data}
          title={kind === "exam" ? "分享考试成绩" : "分享这次练习"}
          share={() => (kind === "exam" ? shareExamAction(id) : sharePracticeAction(id))}
        />
      )}
    </>
  );
}
