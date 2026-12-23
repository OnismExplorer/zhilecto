/**
 * Database access for both supported drivers (no `server-only` marker so CLI scripts and tests
 * can import it; application code imports "@/lib/db").
 *
 *   DATABASE_DRIVER=postgres  DATABASE_URL=postgres://…   (row level security + explicit owner filters)
 *   DATABASE_DRIVER=sqlite    SQLITE_PATH=./data/zhilecto.db (explicit owner filters + write-guard triggers)
 *
 * Every user-scoped query runs inside `withUser`, which pins the transaction to one account.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import postgres from "postgres";
import { compile, makeTx, toCamel, type Dialect, type Fragment, type Tx } from "./sql";
import { mysqlDriver } from "./mysql";

export type { Tx, Dialect } from "./sql";

export type Role = "app" | "admin";

export function configuredDialect(): Dialect {
  const d = process.env.DATABASE_DRIVER?.trim().toLowerCase();
  if (d === "sqlite" || d === "postgres" || d === "mysql") return d;
  if (d) throw new Error(`DATABASE_DRIVER must be "postgres", "sqlite" or "mysql" (got "${d}")`);
  const url = process.env.DATABASE_URL;
  return url?.startsWith("mysql://") ? "mysql" : url ? "postgres" : "sqlite";
}

export type TxOptions = {
  isolation?: "repeatable read";
  readOnly?: boolean;
  /** Extra app.* settings for PostgreSQL policies (e.g. a bank share token). SQLite ignores them. */
  settings?: Partial<Record<"share_token" | "invite_token" | "card_token" | "site_counts" | "exam_clock", string>>;
};

export interface Driver {
  dialect: Dialect;
  transaction<T>(userId: string, fn: (tx: Tx) => PromiseLike<T>, opts?: TxOptions): Promise<T>;
  /** Single statements outside a transaction (authentication tables only). */
  query(): Tx;
  /** Underlying postgres.js client (LISTEN/NOTIFY); undefined for SQLite. */
  pg?: postgres.Sql;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

function pgClient(url: string, max: number) {
  return postgres(url, {
    max,
    idle_timeout: 30,
    // Transaction-mode poolers (e.g. PgBouncer / Supabase pooler on 6543) need prepare: false.
    prepare: process.env.DATABASE_PREPARE !== "false",
    onnotice: () => {},
    // v3's parameter typing: a Date goes out as timestamptz, a boolean as boolean, so queries that
    // pass a Date to date_trunc() or interval arithmetic need no casts (postgres v4 otherwise lets
    // the server decide, see its "Upgrading from v3").
    infer: true,
    // count(*) and sum() come back as JavaScript numbers, matching SQLite.
    types: {
      int8: { to: 20, from: [20], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
      numeric: { to: 1700, from: [1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
    },
    // Only column names are converted; JSON values keep their keys exactly as stored.
    transform: { column: { from: postgres.toCamel }, undefined: null },
  });
}

function pgExec(client: postgres.Sql | postgres.TransactionSql) {
  return async (f: Fragment) => {
    const { text, params } = compile(f, "postgres");
    const values = params.map((p) => (p.json ? (p.value as postgres.JSONValue) : p.value === undefined ? null : p.value));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return client.unsafe(text, values as any[], { prepare: process.env.DATABASE_PREPARE !== "false" });
  };
}

function postgresDriver(role: Role): Driver {
  const url = role === "admin" ? process.env.DATABASE_ADMIN_URL : process.env.DATABASE_URL;
  if (!url) throw new Error(`${role === "admin" ? "DATABASE_ADMIN_URL" : "DATABASE_URL"} is not set`);
  const client = pgClient(url, role === "admin" ? 2 : Number(process.env.DATABASE_POOL_MAX ?? 10));
  return {
    dialect: "postgres",
    pg: client,
    async transaction(userId, fn, opts) {
      const mode = [opts?.isolation ? `isolation level ${opts.isolation}` : "", opts?.readOnly ? "read only" : ""]
        .filter(Boolean)
        .join(" ");
      const run = async (t: postgres.TransactionSql) => {
        const [{ now }] = await t<{ now: Date }[]>`SELECT set_config('app.user_id', ${userId}, true), now() AS now`;
        for (const [key, value] of Object.entries(opts?.settings ?? {})) {
          await t`SELECT set_config(${`app.${key}`}, ${value ?? ""}, true)`;
        }
        return await fn(makeTx("postgres", now, userId, pgExec(t)));
      };
      return (await (mode ? client.begin(mode, run) : client.begin(run))) as never;
    },
    query() {
      return makeTx("postgres", new Date(), "", pgExec(client));
    },
    close: () => client.end(),
  };
}

// ---------------------------------------------------------------------------
// SQLite
// ---------------------------------------------------------------------------

/**
 * Converts SQLite values to the shapes PostgreSQL returns: declared TIMESTAMP columns (and
 * expressions named *_at) become Date, BOOLEAN columns (and is_/was_/has_ expressions) become
 * booleans, JSON columns are parsed.
 */
/** Adds PostgreSQL-style `count` (affected rows) without making it an enumerable array key. */
function withCount<T extends unknown[]>(rows: T, count: number) {
  return Object.defineProperty(rows, "count", { value: count, enumerable: false });
}

const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const BOOL_NAMES = /^(is|was|has|can)[A-Z]|^(archived|starred)$/;

type ColumnInfo = { name: string; key: string; type: string | null };

function convert(value: unknown, col: ColumnInfo): unknown {
  if (value === null || value === undefined) return null;
  const type = col.type?.toUpperCase() ?? null;
  if (type === "TIMESTAMP" || (!type && typeof value === "string" && (col.key.endsWith("At") || col.key === "at") && TS_RE.test(value))) {
    return new Date(value as string);
  }
  if (type === "BOOLEAN" || (!type && BOOL_NAMES.test(col.key) && (value === 0 || value === 1))) return value === 1 || value === true;
  if (type === "JSON" && typeof value === "string") return JSON.parse(value);
  if (value instanceof Uint8Array && !(value instanceof Buffer)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  return value;
}

function sqliteParam(v: unknown, json?: boolean): unknown {
  if (json) return JSON.stringify(v ?? null);
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "bigint") return v;
  if (v instanceof Uint8Array) return v;
  if (typeof v === "object") return JSON.stringify(v);
  return v;
}

type SqliteConn = {
  db: DatabaseSync;
  /** Role and user of the running transaction; transactions are serialized (see `locked`). */
  current: { role: Role; userId: string } | null;
  locked<T>(fn: () => Promise<T>): Promise<T>;
  inTx: AsyncLocalStorage<boolean>;
  exec(f: Fragment): Promise<unknown>;
  close(): Promise<void>;
};

declare global {
  var __zhilectoSqlite: SqliteConn | undefined;
}

/** One connection per process shared by the app and admin roles, so they can never deadlock. */
function sqliteConn(): SqliteConn {
  if (globalThis.__zhilectoSqlite) return globalThis.__zhilectoSqlite;
  const file = process.env.SQLITE_PATH || path.join("data", "zhilecto.db");
  if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(/*turbopackIgnore: true*/ file)), { recursive: true });
  // Loaded lazily (and outside the bundler's module graph) so PostgreSQL deployments never touch it.
  const { DatabaseSync: Database } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const db: DatabaseSync = new Database(file, { timeout: 5000 });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;");

  const conn: SqliteConn = {
    db,
    current: null,
    inTx: new AsyncLocalStorage<boolean>(),
    locked: null!,
    exec: null!,
    close: null!,
  };
  // Write guards (see db/migrations/sqlite) compare owner_id with app_user_id(). Outside a user
  // transaction the app gets "" so stray writes fail; the admin role gets NULL (no guard).
  db.function("app_user_id", { deterministic: false }, () => {
    const c = conn.current;
    if (!c) return "";
    return c.userId || (c.role === "admin" ? null : "");
  });

  const cache = new Map<string, { stmt: StatementSync; cols: ColumnInfo[] }>();
  const prepare = (text: string) => {
    let entry = cache.get(text);
    if (!entry) {
      const stmt = db.prepare(text);
      const cols = stmt.columns().map((c) => ({ name: c.name, key: toCamel(c.name), type: c.type }));
      entry = { stmt, cols };
      if (cache.size > 500) cache.delete(cache.keys().next().value!);
      cache.set(text, entry);
    }
    return entry;
  };
  conn.exec = async (f: Fragment) => {
    const { text, params } = compile(f, "sqlite");
    const { stmt, cols } = prepare(text);
    const args = params.map((p) => sqliteParam(p.value, p.json)) as never[];
    if (!cols.length) return withCount([], Number(stmt.run(...args).changes));
    const rows = stmt.all(...args).map((r) => {
      const out: Record<string, unknown> = {};
      for (const c of cols) out[c.key] = convert((r as Record<string, unknown>)[c.name], c);
      return out;
    });
    return withCount(rows, rows.length);
  };

  // Transactions await between statements on a single connection, so they are serialized.
  let tail: Promise<unknown> = Promise.resolve();
  conn.locked = <T>(fn: () => Promise<T>): Promise<T> => {
    if (conn.inTx.getStore()) return Promise.reject(new Error("nested SQLite transaction (would deadlock)"));
    const run = tail.then(() => conn.inTx.run(true, fn));
    tail = run.catch(() => {});
    return run;
  };
  let closing: Promise<void> | undefined;
  conn.close = () =>
    (closing ??= (async () => {
      if (globalThis.__zhilectoSqlite === conn) globalThis.__zhilectoSqlite = undefined;
      await tail;
      db.close();
    })());
  globalThis.__zhilectoSqlite = conn;
  return conn;
}

// Transactions are serialized, so "now" can be made strictly increasing: rows created by
// consecutive transactions within the same millisecond still sort in creation order.
let lastNow = 0;
function monotonicNow() {
  lastNow = Math.max(Date.now(), lastNow + 1);
  return new Date(lastNow);
}

function sqliteDriver(role: Role): Driver {
  const conn = sqliteConn();
  return {
    dialect: "sqlite",
    transaction(userId, fn, opts) {
      return conn.locked(async () => {
        // 只读快照不抢占写锁，并用 query_only 在数据库层拒绝误写。
        if (opts?.readOnly) conn.db.exec("PRAGMA query_only = ON");
        try {
          conn.db.exec(opts?.readOnly ? "BEGIN" : "BEGIN IMMEDIATE");
          conn.current = { role, userId };
          const result = await fn(makeTx("sqlite", monotonicNow(), userId, conn.exec));
          conn.db.exec("COMMIT");
          return result;
        } catch (err) {
          if (conn.db.isTransaction) conn.db.exec("ROLLBACK");
          throw err;
        } finally {
          conn.current = null;
          if (opts?.readOnly) conn.db.exec("PRAGMA query_only = OFF");
        }
      });
    },
    query() {
      return makeTx("sqlite", new Date(), "", (f) => (conn.inTx.getStore() ? conn.exec(f) : conn.locked(() => conn.exec(f))));
    },
    close: () => conn.close(),
  };
}

// ---------------------------------------------------------------------------
// Shared handles
// ---------------------------------------------------------------------------

declare global {
  var __zhilectoDb: Partial<Record<Role, Driver>> | undefined;
}

function driver(role: Role = "app"): Driver {
  globalThis.__zhilectoDb ??= {};
  const cached = globalThis.__zhilectoDb[role];
  if (cached) return cached;
  const selected = configuredDialect();
  const d = selected === "sqlite" ? sqliteDriver(role) : selected === "mysql" ? mysqlDriver(role) : postgresDriver(role);
  globalThis.__zhilectoDb[role] = d;
  return d;
}

export const dialect = () => driver().dialect;

/** Runs `fn` in a transaction scoped to `userId` (RLS context on PostgreSQL, owner guard on SQLite). */
export function withUser<T>(userId: string, fn: (tx: Tx) => PromiseLike<T>, opts?: TxOptions): Promise<T> {
  if (!userId) throw new Error("withUser requires a user id");
  return driver().transaction(userId, fn, opts);
}

/** A transaction without a user (authentication tables, login throttle). */
export function withSystem<T>(fn: (tx: Tx) => PromiseLike<T>, opts?: TxOptions): Promise<T> {
  return driver().transaction("", fn, opts);
}

/**
 * The schema owner counting across accounts for the administration console. PostgreSQL forces row
 * level security on learners' tables even for their owner; its site_counts policies let such a
 * transaction read those the console counts (migration 0044).
 */
export function withSiteCounts<T>(fn: (tx: Tx) => PromiseLike<T>): Promise<T> {
  return withAdmin(fn, "", { settings: { site_counts: "on" } });
}

/** Single statements on authentication tables, outside any transaction. */
export function system(): Tx {
  return driver().query();
}

/**
 * Schema-owner access for CLI scripts and tests (DATABASE_ADMIN_URL on PostgreSQL). Pass a
 * user id to write that user's rows; on PostgreSQL row level security still applies.
 */
export function withAdmin<T>(fn: (tx: Tx) => PromiseLike<T>, userId = "", opts?: TxOptions): Promise<T> {
  return driver("admin").transaction(userId, fn, opts);
}

export function postgresClient(): postgres.Sql | undefined {
  return driver().pg;
}

export async function closeDb() {
  const handles = globalThis.__zhilectoDb ?? {};
  globalThis.__zhilectoDb = undefined;
  await Promise.all(Object.values(handles).map((d) => d?.close()));
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type DbErrorKind = "unique" | "foreign_key" | "check" | "not_null" | "forbidden";

/** Classifies constraint errors from either driver. */
export function dbErrorKind(err: unknown): DbErrorKind | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as { code?: unknown; errcode?: unknown; message?: unknown };
  if (typeof e.errcode === "number") {
    switch (e.errcode) {
      case 2067:
      case 1555:
        return "unique";
      case 787:
        return "foreign_key";
      case 275:
        return "check";
      case 1299:
        return "not_null";
      case 1811: {
        const m = String(e.message);
        return m.includes("owner_isolation") ? "forbidden" : m.includes("FOREIGN KEY") ? "foreign_key" : "check";
      }
    }
    return undefined;
  }
  switch (String(e.code)) {
    case "23505":
    case "ER_DUP_ENTRY":
      return "unique";
    case "23503":
    case "ER_NO_REFERENCED_ROW":
    case "ER_ROW_IS_REFERENCED":
    case "ER_NO_REFERENCED_ROW_2":
    case "ER_ROW_IS_REFERENCED_2":
      return "foreign_key";
    case "23514":
    case "ER_DATA_TOO_LONG":
    case "ER_CHECK_CONSTRAINT_VIOLATED":
      return "check";
    case "23502":
    case "ER_BAD_NULL_ERROR":
    case "ER_NO_DEFAULT_FOR_FIELD":
      return "not_null";
    case "42501":
      return "forbidden";
  }
  if (String(e.message).includes("owner_isolation")) return "forbidden";
  if (String(e.message).includes("check_constraint")) return "check";
  if (String(e.message).includes("not_null")) return "not_null";
  if (String(e.message).includes("FOREIGN KEY constraint failed")) return "foreign_key";
  return undefined;
}

/** Name of the violated constraint/index when the driver reports it (PostgreSQL only). */
export function dbConstraint(err: unknown): string | undefined {
  const e = err as { constraint_name?: string; code?: string; sqlMessage?: string } | null;
  if (e?.code === "ER_DUP_ENTRY") return /for key '([^']+)'$/.exec(e.sqlMessage ?? "")?.[1].split(".").at(-1);
  return e?.constraint_name ?? undefined;
}
