/**
 * Database-level backup for the configured driver, with rotation:
 *   npm run db:backup                       (BACKUP_DIR=./backups, BACKUP_KEEP=14)
 *   npm run db:backup -- --dir /srv/backups --keep 30
 *
 *   sqlite    VACUUM INTO a consistent copy (safe while the site runs), gzip → .db.gz
 *   postgres  pg_dump --format=custom (BACKUP_DATABASE_URL) → .dump
 *             Every table forces row level security, even for its owner, so the dump needs a role
 *             that bypasses it: zhilecto_backup in db/bootstrap-local.sql (read-only, BYPASSRLS).
 *   mysql     mysqldump --single-transaction (DATABASE_ADMIN_URL) | gzip → .sql.gz
 *
 * Every backup is checked before it counts (integrity_check / pg_restore --list / the dump's
 * completion line), written under a temporary name and renamed when done, so a failed run never
 * leaves a file that looks complete. Then only the newest BACKUP_KEEP backups are kept. With
 * BACKUP_S3_* set, the backup is also copied to S3-compatible storage, which keeps its newest
 * BACKUP_S3_KEEP; when that fails, the local backup stays and the run counts as failed. Passwords
 * reach pg_dump / mysqldump through the environment, never the command line. Schedule it with
 * cron or a systemd timer (see docs/DEPLOYMENT.md → 备份与恢复).
 */
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { createGzip, gunzipSync } from "node:zlib";
import { closeDb, configuredDialect } from "../src/lib/db/core";
import { BACKUP_JOB, recordJob } from "../src/features/system/jobs";
import { backupStorage, s3Client } from "../src/lib/s3";

const NAME = /^zhilecto-(sqlite|postgres|mysql)-\d{8}-\d{6}-\d{3}\.(db\.gz|dump|sql\.gz)$/;

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, "0")}`;
}

/** Runs a tool; resolves with its exit code, stdout piped to `out` when given. */
function run(cmd: string, args: string[], env: Record<string, string>, out?: NodeJS.WritableStream): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", out ? "pipe" : "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (c) => (stderr += c));
    child.on("error", (err) => reject(Object.assign(err, { message: `${cmd}: ${err.message} (is it installed?)` })));
    if (out && child.stdout) child.stdout.pipe(out);
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
  });
}

async function sqliteBackup(target: string) {
  const file = process.env.SQLITE_PATH || path.join("data", "zhilecto.db");
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const copy = `${target}.partial.db`;
  rmSync(copy, { force: true });
  const db = new DatabaseSync(file, { timeout: 10_000 });
  try {
    db.prepare("VACUUM INTO ?").run(copy);
  } finally {
    db.close();
  }
  const check = new DatabaseSync(copy, { readOnly: true });
  try {
    const ok = check.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
    if (ok.integrity_check !== "ok") throw new Error(`integrity_check: ${ok.integrity_check}`);
    const { n } = check.prepare("SELECT count(*) AS n FROM schema_migrations").get() as { n: number };
    if (!n) throw new Error("the copy has no schema");
  } finally {
    check.close();
  }
  await pipeline(createReadStream(copy), createGzip(), createWriteStream(`${target}.partial`));
  rmSync(copy, { force: true });
}

/** Connection settings as libpq / MySQL environment variables (keeps the password off `ps`). */
function urlEnv(kind: "postgres" | "mysql"): { env: Record<string, string>; db: string; user: string; host: string; port: string } {
  const raw = kind === "postgres" ? process.env.BACKUP_DATABASE_URL || process.env.DATABASE_ADMIN_URL : process.env.BACKUP_DATABASE_URL || process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!raw) throw new Error(kind === "postgres" ? "BACKUP_DATABASE_URL is not set" : "DATABASE_ADMIN_URL is not set");
  const u = new URL(raw);
  const db = decodeURIComponent(u.pathname.replace(/^\//, ""));
  const user = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  if (kind === "postgres") {
    return { env: { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: user, PGPASSWORD: password, PGDATABASE: db }, db, user, host: u.hostname, port: u.port || "3306" };
  }
  return { env: { MYSQL_PWD: password }, db, user, host: u.hostname, port: u.port || "3306" };
}

async function postgresBackup(target: string) {
  const { env } = urlEnv("postgres");
  const partial = `${target}.partial`;
  const dump = await run("pg_dump", ["--format=custom", "--compress=6", "--file", partial], env);
  if (dump.code !== 0) {
    if (/row-level security/.test(dump.stderr)) {
      throw new Error(
        "pg_dump was stopped by row level security. Set BACKUP_DATABASE_URL to a read-only role that bypasses it " +
          "(zhilecto_backup: CREATE ROLE … LOGIN BYPASSRLS; GRANT pg_read_all_data TO …; see db/bootstrap-local.sql).",
      );
    }
    throw new Error(`pg_dump failed: ${dump.stderr.trim()}`);
  }
  const list = await run("pg_restore", ["--list", partial], env);
  if (list.code !== 0) throw new Error(`pg_restore --list could not read the dump: ${list.stderr.trim()}`);
}

async function mysqlBackup(target: string) {
  const { env, db, user, host, port } = urlEnv("mysql");
  const partial = `${target}.partial`;
  const gzip = createGzip();
  const written = pipeline(gzip, createWriteStream(partial));
  const dump = await run(
    "mysqldump",
    ["--single-transaction", "--routines", "--triggers", "--hex-blob", "--default-character-set=utf8mb4", "-h", host, "-P", port, "-u", user, db],
    env,
    gzip,
  );
  await written;
  if (dump.code !== 0) throw new Error(`mysqldump failed: ${dump.stderr.trim()}`);
  // mysqldump ends with "-- Dump completed on …"; without it the dump was cut short.
  if (!/-- Dump completed/.test(gunzipSync(readFileSync(partial)).subarray(-300).toString("utf8"))) throw new Error("the dump is incomplete");
}

/** The backups among these file names beyond the newest `keep`, by the time in the name (the site may have changed its database). */
export function outdated(names: string[], keep: number): string[] {
  const time = (f: string) => /\d{8}-\d{6}-\d{3}/.exec(f)![0];
  return names.filter((f) => NAME.test(f)).sort((a, b) => (time(a) < time(b) ? 1 : time(a) > time(b) ? -1 : 0)).slice(keep);
}

/** Copies a backup to the configured storage and deletes the oldest there. Null: none is configured. */
async function copyToStorage(file: string): Promise<{ bucket: string; key: string; kept: number } | null> {
  const storage = backupStorage();
  if (!storage) return null;
  const s3 = s3Client(storage);
  const key = storage.prefix + path.basename(file);
  await s3.putFile(key, file);
  // Only this script's own files right under the prefix.
  const names = (await s3.list(`${storage.prefix}zhilecto-`)).map((k) => k.slice(storage.prefix.length)).filter((f) => NAME.test(f));
  const old = storage.keep ? outdated(names, storage.keep) : [];
  for (const f of old) await s3.remove(storage.prefix + f);
  return { bucket: storage.bucket, key, kept: names.length - old.length };
}

/** Deletes all but the newest `keep` backups in `dir` (only files this script names). */
export function rotate(dir: string, keep: number) {
  const removed = outdated(readdirSync(dir), keep);
  for (const f of removed) rmSync(path.join(dir, f), { force: true });
  return removed;
}

/**
 * Notes the run for 后台 → 系统状态 (and its overdue alert). A courtesy: a backup that was written
 * stays a success when this fails, e.g. when only BACKUP_DATABASE_URL is set.
 */
async function note(startedAt: Date, run: { error?: unknown; detail?: Record<string, unknown> }) {
  // Never create an empty database at a mistyped SQLITE_PATH.
  if (configuredDialect() === "sqlite" && !existsSync(process.env.SQLITE_PATH || path.join("data", "zhilecto.db"))) return;
  try {
    await recordJob(BACKUP_JOB, { startedAt, durationMs: Date.now() - startedAt.getTime(), ...run });
  } catch (err) {
    console.warn(`the run could not be recorded for the status page: ${err instanceof Error ? err.message : err}`);
  } finally {
    await closeDb().catch(() => {});
  }
}

async function main() {
  const startedAt = new Date();
  const { values } = parseArgs({ options: { dir: { type: "string" }, keep: { type: "string" } } });
  const dir = path.resolve(values.dir ?? process.env.BACKUP_DIR ?? "backups");
  const keep = Number(values.keep ?? process.env.BACKUP_KEEP ?? 14);
  if (!Number.isInteger(keep) || keep < 1) throw new Error("BACKUP_KEEP must be a whole number ≥ 1");
  mkdirSync(dir, { recursive: true });
  const dialect = configuredDialect();
  const ext = dialect === "sqlite" ? "db.gz" : dialect === "postgres" ? "dump" : "sql.gz";
  const target = path.join(dir, `zhilecto-${dialect}-${stamp()}.${ext}`);
  try {
    if (dialect === "sqlite") await sqliteBackup(target);
    else if (dialect === "postgres") await postgresBackup(target);
    else await mysqlBackup(target);
    renameSync(`${target}.partial`, target);
  } catch (err) {
    rmSync(`${target}.partial`, { force: true });
    rmSync(`${target}.partial.db`, { force: true });
    await note(startedAt, { error: err });
    throw err;
  }
  const size = statSync(target).size;
  console.log(`backup written: ${target} (${(size / 1024 / 1024).toFixed(2)} MB)`);
  const removed = rotate(dir, keep);
  if (removed.length) console.log(`removed ${removed.length} older backup(s), keeping ${keep}`);
  let remote: Awaited<ReturnType<typeof copyToStorage>>;
  try {
    remote = await copyToStorage(target);
  } catch (err) {
    const error = new Error(`the backup is on this machine only, it could not be copied to the storage: ${err instanceof Error ? err.message : err}`);
    await note(startedAt, { error });
    throw error;
  }
  if (remote) console.log(`copied to ${remote.bucket}/${remote.key} (${remote.kept} backup(s) there)`);
  await note(startedAt, { detail: { ...(remote ? { remote } : {}), file: path.basename(target), size, kept: readdirSync(dir).filter((f) => NAME.test(f)).length } });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("db-backup.ts")) {
  main().catch((err) => {
    console.error(`backup failed: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  });
}
