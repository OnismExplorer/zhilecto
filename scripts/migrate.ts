/**
 * Applies SQL migrations in filename order for the configured driver:
 *   db/migrations/postgres/*.sql  (DATABASE_ADMIN_URL — the schema owner, never the app role)
 *   db/migrations/sqlite/*.sql    (SQLITE_PATH)
 *   npm run db:migrate
 */
import { mkdirSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { createConnection, type RowDataPacket } from "mysql2/promise";
import { allowPublicKeyRetrieval } from "../src/lib/db/mysql-options";
import { configuredDialect } from "../src/lib/db/core";
import { ER_BINLOG_CREATE_ROUTINE_NEED_SUPER, explainTriggerFailure } from "../src/lib/db/mysql-migration-errors";

async function pending(dir: string, applied: Set<string>) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  return Promise.all(
    files.filter((f) => !applied.has(f)).map(async (f) => ({ name: f, body: await readFile(path.join(dir, f), "utf8") })),
  );
}

async function migratePostgres() {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL is not set");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`;
    const applied = new Set((await sql<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
    const todo = await pending(path.join(process.cwd(), "db", "migrations", "postgres"), applied);
    for (const m of todo) {
      await sql.begin(async (tx) => {
        await tx.unsafe(m.body);
        await tx`INSERT INTO schema_migrations (name) VALUES (${m.name})`;
      });
      console.log(`applied ${m.name}`);
    }
    return todo.length;
  } finally {
    await sql.end();
  }
}

async function migrateSqlite() {
  const file = process.env.SQLITE_PATH || path.join("data", "zhilecto.db");
  if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(file, { timeout: 5000 });
  // Migrations run as the schema owner: the owner write guards are not applied.
  db.function("app_user_id", () => null);
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))`);
    const rows = db.prepare("SELECT name FROM schema_migrations").all() as { name: string }[];
    const todo = await pending(path.join(process.cwd(), "db", "migrations", "sqlite"), new Set(rows.map((r) => r.name)));
    for (const m of todo) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.exec(m.body);
        db.prepare("INSERT INTO schema_migrations (name) VALUES (?)").run(m.name);
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
      console.log(`applied ${m.name}`);
    }
    return todo.length;
  } finally {
    db.close();
  }
}

function mysqlStatements(body: string) {
  const result: string[] = [];
  let delimiter = ";";
  let statement = "";
  for (const line of body.split(/\r?\n/)) {
    const text = line.trim();
    if (!text || text.startsWith("--")) continue;
    if (text.startsWith("DELIMITER ")) {
      if (statement) throw new Error("Incomplete MySQL migration statement");
      delimiter = text.slice("DELIMITER ".length);
      continue;
    }
    statement += line + "\n";
    if (text.endsWith(delimiter)) {
      result.push(statement.trimEnd().slice(0, -delimiter.length));
      statement = "";
    }
  }
  if (statement) throw new Error("Incomplete MySQL migration statement");
  return result;
}

async function migrateMysql() {
  const uri = process.env.DATABASE_ADMIN_URL;
  if (!uri?.startsWith("mysql://")) throw new Error("DATABASE_ADMIN_URL must be a mysql:// URL");
  const connection = await createConnection({ uri, timezone: "Z", charset: "UTF8MB4_BIN", multipleStatements: false, allowPublicKeyRetrieval: allowPublicKeyRetrieval(uri) });
  try {
    const [[lock]] = await connection.query<(RowDataPacket & { locked: number })[]>(
      "SELECT GET_LOCK(CONCAT('zhilecto:migrate:', MD5(DATABASE())), 30) AS locked");
    if (lock.locked !== 1) throw new Error("Could not acquire MySQL migration lock");
    await connection.query("SET time_zone = '+00:00'");
    await connection.query("CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(191) PRIMARY KEY, applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)) ENGINE=InnoDB");
    const [applied] = await connection.query<(RowDataPacket & { name: string })[]>("SELECT name FROM schema_migrations");
    const todo = await pending(path.join(process.cwd(), "db", "migrations", "mysql"), new Set(applied.map(({ name }) => name)));
    for (const migration of todo) {
      for (const sql of mysqlStatements(migration.body)) {
        const trigger = /^CREATE TRIGGER `([a-z_]+)`/i.exec(sql);
        if (trigger) {
          // MySQL 5.7 DDL commits independently. Resume an interrupted initial migration.
          const [installed] = await connection.execute<RowDataPacket[]>(
            "SELECT 1 FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=?", [trigger[1]]);
          if (installed.length) continue;
          try {
            await connection.query(sql);
          } catch (err) {
            // Binary logging refuses triggers to an account without SUPER (1419): say who can fix it.
            if ((err as { errno?: number }).errno !== ER_BINLOG_CREATE_ROUTINE_NEED_SUPER) throw err;
            const vars = await connection.query<RowDataPacket[]>("SELECT @@log_bin AS logBin, @@log_bin_trust_function_creators AS trust")
              .then(([[row]]) => row, () => undefined);
            throw explainTriggerFailure(err, { migration: migration.name, trigger: trigger[1], logBin: vars?.logBin, trustCreators: vars?.trust });
          }
          continue;
        }
        await connection.query(sql);
      }
      await connection.execute("INSERT INTO schema_migrations (name) VALUES (?)", [migration.name]);
      console.log(`applied ${migration.name}`);
    }
    return todo.length;
  } finally {
    await connection.end();
  }
}

async function main() {
  const dialect = configuredDialect();
  const count = dialect === "sqlite" ? await migrateSqlite() : dialect === "mysql" ? await migrateMysql() : await migratePostgres();
  console.log(count ? `${count} migration(s) applied (${dialect})` : `database is up to date (${dialect})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
