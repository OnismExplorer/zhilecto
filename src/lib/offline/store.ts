"use client";

/**
 * Device-local offline data (IndexedDB "zl-offline"): downloaded packs and the queue of ratings
 * made without a connection. Every record carries its user id; signing out deletes everything.
 */
import type { OfflinePack, OfflineRating, SyncResult } from "@/features/offline/service";

const DB = "zl-offline";
const LAST_USER = "zl:last-user";

export type StoredPack = OfflinePack & {
  userId: string;
  downloadedAt: string;
  /** Ratings made in this pack, by question id. */
  done?: Record<string, "again" | "hard" | "good">;
  /** Review-state version expected for the next offline rating of a question. */
  versions?: Record<string, number>;
};
export type QueuedRating = OfflineRating & {
  userId: string;
  status: "pending" | "conflict" | "invalid";
  message?: string;
  prompt: string;
};

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("packs", { keyPath: "packId" }).createIndex("userId", "userId");
      db.createObjectStore("queue", { keyPath: "requestId" }).createIndex("userId", "userId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: "packs" | "queue", mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => {
      db.close();
      resolve(req ? req.result : (undefined as T));
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

const byUser = <T>(store: "packs" | "queue", userId: string) =>
  run<T[]>(store, "readonly", (s) => s.index("userId").getAll(userId) as IDBRequest<T[]>);

export const listPacks = (userId: string) => byUser<StoredPack>("packs", userId);
export const savePack = (pack: StoredPack) => run("packs", "readwrite", (s) => s.put(pack));
export const deletePack = (packId: string) => run("packs", "readwrite", (s) => s.delete(packId));
export const listQueue = (userId: string) => byUser<QueuedRating>("queue", userId);
export const queueRating = (r: QueuedRating) => run("queue", "readwrite", (s) => s.put(r));
export const dropQueued = (requestId: string) => run("queue", "readwrite", (s) => s.delete(requestId));

/** Remembers who used this device last, so the offline page knows whose packs to show. */
export function rememberUser(user: { id: string; displayName: string | null }) {
  try {
    localStorage.setItem(LAST_USER, JSON.stringify(user));
  } catch {
    /* storage unavailable */
  }
}

export function lastUser(): { id: string; displayName: string | null } | null {
  try {
    return JSON.parse(localStorage.getItem(LAST_USER) ?? "null");
  } catch {
    return null;
  }
}

/** Removes all offline data and cached pages (on sign-out). */
export async function clearOfflineData() {
  try {
    localStorage.removeItem(LAST_USER);
  } catch {
    /* ignore */
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  navigator.serviceWorker?.controller?.postMessage({ type: "clear-private" });
}

let syncing: Promise<{ applied: number; failed: number; remaining: number } | null> | null = null;

/** Uploads pending ratings; keeps conflicts/invalid ones (with the reason) until dismissed. */
export function syncQueue(userId: string) {
  syncing ??= (async () => {
    try {
      const pending = (await listQueue(userId)).filter((r) => r.status === "pending");
      if (!pending.length || !navigator.onLine) return null;
      const ratings = pending.map(({ requestId, packId, questionId, rating, reviewedAt, expectedStateVersion }) => ({
        requestId,
        packId,
        questionId,
        rating,
        reviewedAt,
        expectedStateVersion,
      }));
      const res = await fetch("/api/offline/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ratings }) });
      if (!res.ok) return null;
      const { data } = (await res.json()) as { data: SyncResult[] };
      let applied = 0;
      let failed = 0;
      for (const r of data) {
        const item = pending.find((p) => p.requestId === r.requestId);
        if (!item) continue;
        if (r.status === "applied" || r.status === "replayed") {
          applied++;
          await dropQueued(r.requestId);
        } else {
          failed++;
          await queueRating({ ...item, status: r.status, message: r.message });
        }
      }
      return { applied, failed, remaining: (await listQueue(userId)).length };
    } catch {
      return null;
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}
