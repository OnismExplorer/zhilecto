"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** A secret shown once (a temporary password, an invite link) with a copy button. */
export function OneTimeSecret({ label, value, note }: { label: string; value: string; note: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <div className="text-sm font-medium">{label}</div>
      <div className="flex items-center gap-2 rounded-xl border border-line bg-paper-2 px-3 py-2.5">
        <code className="min-w-0 flex-1 font-mono text-sm break-all select-all">{value}</code>
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              // Clipboard blocked: the text stays selectable.
            }
          }}
        >
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? "已复制" : "复制"}
        </Button>
      </div>
      <Alert tone="warning">{note}</Alert>
    </div>
  );
}
