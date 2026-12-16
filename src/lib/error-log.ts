// No `server-only` marker: instrumentation.ts loads this outside the React server environment.
import { randomUUID } from "node:crypto";
import { withAdmin, type Tx } from "@/lib/db/core";

/**
 * The server's error log (管理后台 → 错误日志): errors caught while answering requests
 * (instrumentation.ts) and Content Security Policy violations browsers report (/api/csp-report).
 *
 * Recording never throws and never waits on a broken database for long: if the row cannot be
 * written, the error still goes to the console. Each process writes at most 60 rows a minute per
 * kind, so a storm (or someone posting fake reports) cannot flood the table; rows older than
 * 30 days are dropped now and then.
 */
export type ErrorKind = "server" | "csp";
export type ErrorEntry = {
  id: string;
  kind: ErrorKind;
  digest: string | null;
  message: string;
  detail: string | null;
  path: string | null;
  method: string | null;
  route: string | null;
  occurredAt: Date;
};

const PER_MINUTE = 60;
const KEEP_DAYS = 30;
const buckets = new Map<ErrorKind, { minute: number; n: number }>();

function admit(kind: ErrorKind) {
  const minute = Math.floor(Date.now() / 60_000);
  const b = buckets.get(kind);
  if (!b || b.minute !== minute) {
    buckets.set(kind, { minute, n: 1 });
    return true;
  }
  return ++b.n <= PER_MINUTE;
}

const clip = (s: string | null | undefined, n: number) => (s == null ? null : s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function recordError(entry: { kind: ErrorKind; message: string; digest?: string | null; detail?: string | null; path?: string | null; method?: string | null; route?: string | null }) {
  if (!admit(entry.kind)) return false;
  try {
    await withAdmin(async (tx) => {
      await tx`
        INSERT INTO server_errors (id, kind, digest, message, detail, path, method, route, occurred_at)
        VALUES (${randomUUID()}, ${entry.kind}, ${clip(entry.digest, 64)}, ${clip(entry.message, 2000) ?? ""}, ${clip(entry.detail, 20000)},
          ${clip(entry.path, 2000)}, ${clip(entry.method, 10)}, ${clip(entry.route, 300)}, ${tx.now})`;
      if (Math.random() < 0.02) await tx`DELETE FROM server_errors WHERE occurred_at < ${new Date(tx.now.getTime() - KEEP_DAYS * 86400_000)}`;
    });
    return true;
  } catch (err) {
    console.error("could not record the error in the error log", err);
    return false;
  }
}

export type ErrorFilter = { kind?: ErrorKind | null; q?: string | null; page?: number; size?: number };

/** Newest first. `q` matches the 错误编号 (digest) exactly, or the message / path as text. */
export async function listErrors(tx: Tx, { kind, q, page = 1, size = 30 }: ErrorFilter) {
  const text = q?.trim().slice(0, 200) || null;
  const where = tx.join(
    [
      tx`1 = 1`,
      ...(kind ? [tx`kind = ${kind}`] : []),
      ...(text ? [tx`(digest = ${text} OR ${tx.contains("message", text)} OR ${tx.contains("path", text)})`] : []),
    ],
    " AND ",
  );
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM server_errors WHERE ${where}`;
  const rows = await tx<ErrorEntry[]>`
    SELECT id, kind, digest, message, detail, path, method, route, occurred_at FROM server_errors
    WHERE ${where} ORDER BY occurred_at DESC, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return { rows: rows.map((r) => ({ ...r, occurredAt: new Date(r.occurredAt) })), total: Number(n) };
}

/** Errors in the last 24 hours, by kind (the console's overview). */
export async function recentErrorCounts(tx: Tx) {
  const since = new Date(tx.now.getTime() - 86400_000);
  const rows = await tx<{ kind: ErrorKind; n: number }[]>`SELECT kind, count(*) AS n FROM server_errors WHERE occurred_at >= ${since} GROUP BY kind`;
  const out = { server: 0, csp: 0 };
  for (const r of rows) out[r.kind] = Number(r.n);
  return out;
}

export async function clearErrors(tx: Tx) {
  return (await tx`DELETE FROM server_errors`).count;
}
