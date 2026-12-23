"use client";

import { useEffect, useRef } from "react";

/**
 * Stops browser runs: `start` gives a run its signal, `stop` ends it (also when the page is left,
 * so an endless loop does not go on in the background).
 */
export function useRunStop() {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  return {
    start: () => (current.current = new AbortController()).signal,
    stop: () => current.current?.abort(),
  };
}
