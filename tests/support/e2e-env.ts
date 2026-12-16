import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { testDatabasePort } from "./database-port.mjs";

/**
 * Environment for the end-to-end server and fixtures: .env.e2e (PostgreSQL) by default,
 * or the SQLite file .tmp/e2e.db with E2E_DRIVER=sqlite.
 */
export function e2eEnv(): Record<string, string> {
  const base = parseEnv(readFileSync(".env.e2e", "utf8")) as Record<string, string>;
  if (process.env.E2E_DRIVER === "sqlite") {
    const { DATABASE_URL: _u, DATABASE_ADMIN_URL: _a, ...rest } = base;
    return { ...rest, DATABASE_DRIVER: "sqlite", SQLITE_PATH: ".tmp/e2e.db" };
  }
  return { ...testDatabasePort(base), DATABASE_DRIVER: "postgres" };
}

/** Applies the e2e environment to this process (fixtures talk to the database directly). */
export function applyE2eEnv() {
  Object.assign(process.env, e2eEnv());
}
