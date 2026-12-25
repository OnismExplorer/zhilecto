"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { blockOf, findKeys } from "@/lib/dom-pieces";
import { matchKey } from "@/lib/cloze";
import { prefersReducedMotion } from "@/lib/motion/spring";

const SHOWN_MS = 6000;

/**
 * Takes the reader to the passage a source of 问资料 points at (`?find=`, the first letters of it):
 * scrolls there and marks its paragraph for a moment. Without a match the page opens at the top as usual.
 */
export function FindPassage() {
  return (
    <Suspense>
      <Finder />
    </Suspense>
  );
}

function Finder() {
  const key = matchKey(useSearchParams().get("find") ?? "").slice(0, 60);
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = here.current?.closest("article");
    if (!root || key.length < 4) return;
    let done: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    // The text may still be on its way (a formula renderer being loaded).
    const look = setInterval(() => {
      const [range] = findKeys(root, [key]);
      if (!range && ++tries < 20) return;
      clearInterval(look);
      if (!range) return;
      const block = blockOf(range.startContainer, root);
      block.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      if (typeof Highlight === "undefined" || !CSS.highlights) return;
      const whole = document.createRange();
      if (block === root) {
        whole.setStart(range.startContainer, range.startOffset);
        whole.setEnd(range.endContainer, range.endOffset);
      }
      else whole.selectNodeContents(block);
      CSS.highlights.set("zl-found", new Highlight(whole));
      done = setTimeout(() => CSS.highlights.delete("zl-found"), SHOWN_MS);
    }, 100);
    return () => {
      clearInterval(look);
      clearTimeout(done);
      if (typeof Highlight !== "undefined") CSS.highlights?.delete("zl-found");
    };
  }, [key]);
  return <span ref={here} hidden />;
}
