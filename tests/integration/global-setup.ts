import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";

/** Applies migrations to the isolated test database before the integration suite. */
export default function setup(project: { config: { env?: Record<string, string> } }) {
  // The project env (vitest.config.mts) selects the driver and the isolated database.
  const env = { ...process.env, ...project.config.env };
  if (env.DATABASE_DRIVER === "sqlite") {
    if (!/\.tmp\/test[^/]*\.db$/.test(env.SQLITE_PATH ?? "")) throw new Error("SQLite tests must use .tmp/test*.db");
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${env.SQLITE_PATH}${suffix}`, { force: true });
  } else if (!/\/zhilecto_test$/.test(env.DATABASE_ADMIN_URL ?? "") || !/\/zhilecto_test$/.test(env.DATABASE_URL ?? "")) {
    throw new Error("Integration tests must target the zhilecto_test database (see .env.test).");
  }
  if (env.DATABASE_DRIVER === "mysql") {
    for (const uri of [env.DATABASE_URL, env.DATABASE_ADMIN_URL]) {
      const url = new URL(uri ?? "");
      if (url.protocol !== "mysql:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
        throw new Error("MySQL integration tests require a loopback mysql:// URL for zhilecto_test.");
      }
    }
  }
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { stdio: "inherit", env });
}
