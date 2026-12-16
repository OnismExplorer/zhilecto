import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";
import { testDatabasePort } from "./tests/support/database-port.mjs";

const alias = {
  "@": path.resolve(import.meta.dirname, "src"),
  // `server-only` throws outside a React Server environment; it is a no-op marker in tests.
  "server-only": path.resolve(import.meta.dirname, "tests/support/server-only.ts"),
};

/**
 * Database suites run once per driver against isolated test databases: .env.test (PostgreSQL)
 * or the SQLite file .tmp/test.db.
 */
function testEnv(driver: "postgres" | "sqlite" | "mysql"): Record<string, string> {
  if (driver === "sqlite") return { DATABASE_DRIVER: "sqlite", SQLITE_PATH: ".tmp/test.db" };
  if (driver === "mysql") return {
    DATABASE_DRIVER: "mysql",
    DATABASE_URL: process.env.TEST_MYSQL_URL ?? "",
    DATABASE_ADMIN_URL: process.env.TEST_MYSQL_ADMIN_URL ?? "",
  };
  const file = path.resolve(import.meta.dirname, ".env.test");
  const base = existsSync(file) ? (parseEnv(readFileSync(file, "utf8")) as Record<string, string>) : {};
  return { ...testDatabasePort(base), DATABASE_DRIVER: "postgres" };
}

const dbSuite = (name: string, include: string, driver: "postgres" | "sqlite" | "mysql", timeouts: { test: number; hook: number }) => ({
  resolve: { alias },
  test: {
    name,
    include: [include],
    environment: "node" as const,
    env: testEnv(driver),
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    testTimeout: timeouts.test,
    hookTimeout: timeouts.hook,
  },
});

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" },
      },
      {
        resolve: { alias },
        test: { name: "judge-docker", include: ["tests/judge-docker/**/*.test.ts"], environment: "node", fileParallelism: false, testTimeout: 180_000, hookTimeout: 30_000 },
      },
      dbSuite("integration", "tests/integration/**/*.test.ts", "postgres", { test: 30_000, hook: 60_000 }),
      dbSuite("integration-sqlite", "tests/integration/**/*.test.ts", "sqlite", { test: 30_000, hook: 60_000 }),
        ...(process.env.TEST_MYSQL_URL ? [dbSuite("integration-mysql", "tests/integration/**/*.test.ts", "mysql", { test: 30_000, hook: 60_000 })] : []),
      dbSuite("perf", "tests/perf/**/*.test.ts", "postgres", { test: 600_000, hook: 600_000 }),
      dbSuite("perf-sqlite", "tests/perf/**/*.test.ts", "sqlite", { test: 600_000, hook: 600_000 }),
    ],
  },
});
