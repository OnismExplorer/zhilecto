import { clsx } from "clsx";
import type { HTMLAttributes, Ref } from "react";

/**
 * Classes of a scroll area (for scrollers that are not a plain div, such as a listbox or a nav):
 * the scrollbar rests out of sight and fades in while the area is pointed at or focused, and the
 * edges the content continues past fade out (src/styles/chrome.css).
 */
export function scrollArea(axis: "x" | "y" = "y", { fade = true }: { fade?: boolean } = {}) {
  return clsx("zl-scroll", axis === "x" ? "overflow-x-auto" : "overflow-y-auto", fade && (axis === "x" ? "zl-fade-x" : "zl-fade-y"));
}

/** A scrolling region in the house style; see `scrollArea`. */
export function ScrollArea({
  axis = "y",
  fade = true,
  className,
  ref,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { axis?: "x" | "y"; fade?: boolean; ref?: Ref<HTMLDivElement> }) {
  return <div ref={ref} className={clsx(scrollArea(axis, { fade }), className)} {...rest} />;
}
