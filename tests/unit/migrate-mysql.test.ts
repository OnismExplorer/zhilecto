import { afterEach, describe, expect, it, vi } from "vitest";

// A MySQL 8.4 server with binary logging on and log_bin_trust_function_creators off, reached by
// an account with ALL on its own database only: every CREATE TRIGGER is refused with 1419.
const sent: string[] = [];
vi.mock("mysql2/promise", () => ({
  createConnection: async () => ({
    async query(sql: string) {
      sent.push(sql);
      if (sql.startsWith("SELECT GET_LOCK")) return [[{ locked: 1 }]];
      if (sql.startsWith("SELECT name FROM schema_migrations")) return [[]];
      if (sql.startsWith("SELECT @@log_bin")) return [[{ logBin: 1, trust: 0 }]];
      if (/^CREATE TRIGGER/i.test(sql)) {
        throw Object.assign(new Error("You do not have the SUPER privilege and binary logging is enabled"), { errno: 1419, code: "ER_BINLOG_CREATE_ROUTINE_NEED_SUPER" });
      }
      return [[]];
    },
    async execute(sql: string) { sent.push(sql); return [[]]; },
    async end() {},
  }),
}));

afterEach(() => vi.unstubAllEnvs());

describe("npm run db:migrate on MySQL with binary logging", () => {
  it("stops at the first trigger with a diagnosis and never touches server settings", async () => {
    vi.stubEnv("DATABASE_DRIVER", "mysql");
    vi.stubEnv("DATABASE_ADMIN_URL", "mysql://migrator:pw@127.0.0.1:3306/zhilecto");
    const errors: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((e) => void errors.push(e));
    vi.spyOn(console, "log").mockImplementation(() => {});
    const exited = new Promise<number>((resolve) => vi.spyOn(process, "exit").mockImplementation(((code: number) => resolve(code)) as never));
    await import("../../scripts/migrate");
    expect(await exited).toBe(1);
    const err = errors[0] as Error;
    expect(err.message).toContain("MySQL 拒绝创建触发器 `zl_users_ins`（迁移 0001_init.sql）");
    expect(err.message).toContain("log_bin=ON");
    expect(err.message).toContain("log_bin_trust_function_creators=OFF");
    // The tables before it went in; nothing after the refused trigger, no migration recorded.
    expect(sent.filter((s) => /^CREATE TRIGGER/i.test(s))).toHaveLength(1);
    expect(sent.some((s) => s.startsWith("INSERT INTO schema_migrations"))).toBe(false);
    expect(sent.filter((s) => /\bSET\s+(GLOBAL|PERSIST)\b|\bGRANT\b/i.test(s))).toEqual([]);
  });
});
