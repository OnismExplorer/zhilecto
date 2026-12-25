import { clsx } from "clsx";
import { Check } from "lucide-react";
import type { PointCoverage } from "@/lib/recall";

const LABEL: Record<PointCoverage["status"], string> = { covered: "已写到", partial: "提到一部分", missed: "没写到" };

/** How far an answer covers one key point: a tick, a dot or an empty ring. */
export function PointMark({ status }: { status: PointCoverage["status"] }) {
  return (
    <span
      className={clsx(
        "mt-[5px] flex size-[18px] shrink-0 items-center justify-center rounded-full",
        status === "covered" && "bg-good-soft text-good",
        status === "partial" && "bg-hard-soft text-hard",
        status === "missed" && "border border-dashed border-line-strong text-ink-3",
      )}
      role="img"
      aria-label={LABEL[status]}
    >
      {status === "covered" ? <Check className="size-3" aria-hidden="true" /> : status === "partial" ? <span className="size-1.5 rounded-full bg-current" /> : null}
    </span>
  );
}
