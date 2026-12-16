import { useSyncExternalStore } from "react";

/**
 * Device-local drafts. Keys are namespaced by user so one account never sees another's
 * drafts, and everything under the "zl:" prefix is cleared on sign-out.
 */
const PREFIX = "zl:";

export type Draft<T> = { value: T; savedAt: number; baseVersion?: number };

export function draftKey(userId: string, scope: string) {
  return `${PREFIX}${userId}:draft:${scope}`;
}

export function readDraft<T>(key: string): Draft<T> | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Draft<T>) : null;
  } catch {
    return null;
  }
}

/** Returns false when the browser refused to store the draft (quota, private mode…). */
export function writeDraft<T>(key: string, value: T, baseVersion?: number): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify({ value, savedAt: Date.now(), baseVersion } satisfies Draft<T>));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function clearAllLocalData() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
    const sKeys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k?.startsWith(PREFIX)) sKeys.push(k);
    }
    sKeys.forEach((k) => window.sessionStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

function subscribeStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener("zl-drafts", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("zl-drafts", onChange);
  };
}

/** The stored draft value for `key` (null on the server and when there is none). */
export function useStoredDraft(key: string): string | null {
  return useSyncExternalStore(
    subscribeStorage,
    () => readDraft<string>(key)?.value ?? null,
    () => null,
  );
}
