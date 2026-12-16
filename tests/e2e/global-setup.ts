import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { e2eEnv } from "../support/e2e-env";

/** Migrates and empties the isolated e2e database. Refuses to run against anything else. */
export default async function globalSetup() {
  const env = e2eEnv();
  if (env.DATABASE_DRIVER === "sqlite") {
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${env.SQLITE_PATH}${suffix}`, { force: true });
  } else if (!/\/zhilecto_e2e$/.test(env.DATABASE_ADMIN_URL ?? "")) {
    throw new Error("e2e must target zhilecto_e2e");
  }
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { stdio: "inherit", env: { ...process.env, ...env } });
  if (env.DATABASE_DRIVER === "postgres") {
    Object.assign(process.env, env);
    const { closeDb, withAdmin } = await import("../../src/lib/db/core");
    await withAdmin((tx) => tx`TRUNCATE users, import_jobs, login_attempts CASCADE`);
    await closeDb();
  }
}
