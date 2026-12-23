"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearDraft, readDraft, writeDraft, type Draft } from "@/lib/drafts";

export type SyncStatus =
  | { kind: "clean" }
  | { kind: "local" } // saved as a device-local draft only
  | { kind: "local-failed" } // could not even store locally
  | { kind: "saving" }
  | { kind: "saved"; at: number }
  | { kind: "error"; message: string };

/**
 * Form state with an automatic device-local draft. The draft is written shortly after each
 * change and cleared only after the server confirms a save; "已同步" is shown only then.
 */
export function useDraftForm<T extends object>(key: string, initial: T, baseVersion?: number) {
  const [values, setValues] = useState<T>(initial);
  const [status, setStatus] = useState<SyncStatus>({ kind: "clean" });
  const [pendingDraft, setPendingDraft] = useState<Draft<T> | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Serialised once: a question's test cases can be megabytes, and the form renders on every keystroke.
  const [firstJson] = useState(() => JSON.stringify(initial));
  const initialJson = useRef(firstJson);

  useEffect(() => {
    const d = readDraft<T>(key);
    if (d && JSON.stringify(d.value) !== initialJson.current) setPendingDraft(d);
  }, [key]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  /** Updates several fields at once (one draft write). */
  const patch = useCallback(
    (changes: Partial<T>) => {
      setValues((prev) => {
        const next = { ...prev, ...changes };
        dirty.current = true;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          const ok = writeDraft(key, next, baseVersion);
          setStatus(ok ? { kind: "local" } : { kind: "local-failed" });
        }, 400);
        return next;
      });
    },
    [key, baseVersion],
  );

  const set = useCallback(<K extends keyof T>(field: K, value: T[K]) => patch({ [field]: value } as unknown as Partial<T>), [patch]);

  const restoreDraft = useCallback(() => {
    if (!pendingDraft) return;
    // Drafts from older versions may lack newer fields: fill them from the initial values.
    setValues({ ...initial, ...pendingDraft.value });
    dirty.current = true;
    setStatus({ kind: "local" });
    setPendingDraft(null);
  }, [pendingDraft, initial]);

  const discardDraft = useCallback(() => {
    clearDraft(key);
    setPendingDraft(null);
  }, [key]);

  const markSaved = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    clearDraft(key);
    dirty.current = false;
    setStatus({ kind: "saved", at: Date.now() });
  }, [key]);

  const replaceValues = useCallback((v: T) => {
    setValues(v);
    initialJson.current = JSON.stringify(v);
  }, []);

  return { values, set, patch, status, setStatus, pendingDraft, restoreDraft, discardDraft, markSaved, replaceValues };
}
