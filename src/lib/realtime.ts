import "server-only";
import { EventEmitter } from "node:events";
import { dialect, postgresClient, system } from "@/lib/db";

/**
 * Change notifications for live cross-device updates. After a successful write the server
 * publishes "user X changed something"; every open page of that user (any device) receives it
 * over Server-Sent Events and re-fetches its data. With PostgreSQL the signal travels through
 * LISTEN/NOTIFY, so it reaches every app instance; with SQLite (one process) it stays in memory.
 * Notifications carry no content — pages always reload data through the normal authorized path.
 */
const CHANNEL = "zl_changes";
const EVERYONE = "*";

declare global {
  var __zhilectoBus: { emitter: EventEmitter; listening: Promise<void> | null } | undefined;
}

function bus() {
  globalThis.__zhilectoBus ??= { emitter: new EventEmitter().setMaxListeners(0), listening: null };
  return globalThis.__zhilectoBus;
}

async function ensureListening() {
  const b = bus();
  if (dialect() !== "postgres") return;
  b.listening ??= (async () => {
    await postgresClient()!.listen(CHANNEL, (payload) => b.emitter.emit(payload));
  })().catch((err) => {
    b.listening = null;
    console.error("[realtime] LISTEN failed", err);
  });
  await b.listening;
}

export async function publishChange(userIds: string | string[]) {
  const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])].filter(Boolean);
  if (!ids.length) return;
  try {
    if (dialect() === "postgres") {
      for (const id of ids) await system()`SELECT pg_notify(${CHANNEL}, ${id})`;
    } else {
      for (const id of ids) bus().emitter.emit(id);
    }
  } catch (err) {
    // A lost notification only delays the refresh (pages also refresh on focus).
    console.error("[realtime] publish failed", err);
  }
}

/** Every open page of every account (something about the site itself changed: 维护模式). */
export const publishToAll = () => publishChange(EVERYONE);

export async function subscribeChanges(userId: string, onChange: () => void, onSite: () => void = onChange): Promise<() => void> {
  await ensureListening();
  const b = bus();
  b.emitter.on(userId, onChange);
  b.emitter.on(EVERYONE, onSite);
  return () => {
    b.emitter.off(userId, onChange);
    b.emitter.off(EVERYONE, onSite);
  };
}
