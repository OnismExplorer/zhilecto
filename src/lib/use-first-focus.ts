"use client";

import { useEffect, useRef } from "react";

/**
 * Puts the cursor in a form's first field once the page is ready, unless it is in another field
 * already. For forms that are a page of their own: Safari carries out `autofocus` again when React
 * takes over the page, and what was being typed in another field went on in the first one.
 */
export function useFirstFocus<T extends HTMLElement>(on: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (on && !document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) ref.current?.focus({ preventScroll: true });
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}
