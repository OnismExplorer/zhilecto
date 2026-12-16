import { clsx } from "clsx";
import Link from "next/link";
import { labelAttrs, type LabelColor } from "@/lib/taxonomy";

/**
 * A topic or tag as a label in its configured colour. Without a colour, topics keep the pine
 * look and tags the neutral one. The name is always shown: colour never carries meaning alone.
 */
export function TaxonomyLabel({
  kind,
  name,
  color,
  href,
  size = "md",
  className,
}: {
  kind: "topic" | "tag";
  name: string;
  color: LabelColor | null | undefined;
  href?: string;
  size?: "md" | "lg";
  className?: string;
}) {
  const cls = clsx(
    "inline-flex max-w-full items-center gap-1.5 truncate rounded-md font-medium",
    size === "lg" ? "h-8 px-3 text-sm" : "h-6 px-2 text-xs",
    color ? "bg-[var(--label-bg)] text-[var(--label-fg)]" : kind === "topic" ? "bg-pine-soft text-pine" : "bg-paper-2 text-ink-2",
    href && "transition-opacity hover:opacity-80",
    className,
  );
  const body = (
    <>
      {color && <span className={clsx("shrink-0 rounded-full bg-[var(--label-fg)]", size === "lg" ? "size-2" : "size-1.5")} aria-hidden="true" />}
      <span className="truncate">{name}</span>
    </>
  );
  return href ? (
    <Link href={href} {...labelAttrs(color)} className={cls}>
      {body}
    </Link>
  ) : (
    <span {...labelAttrs(color)} className={cls}>
      {body}
    </span>
  );
}
