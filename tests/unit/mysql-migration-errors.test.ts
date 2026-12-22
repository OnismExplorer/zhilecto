import { describe, expect, it } from "vitest";
import { explainTriggerFailure } from "@/lib/db/mysql-migration-errors";

// The shape mysql2 rejects with for MySQL 8.4's default binary logging and an account without SUPER.
const refused = Object.assign(new Error("You do not have the SUPER privilege and binary logging is enabled (you *might* want to use the less safe log_bin_trust_function_creators variable)"), {
  code: "ER_BINLOG_CREATE_ROUTINE_NEED_SUPER", errno: 1419, sqlState: "HY000",
});
const at = { migration: "0001_init.sql", trigger: "zl_users_ins", logBin: 1, trustCreators: 0 };

describe("MySQL trigger migration under binary logging", () => {
  it("names the trigger and migration, the server's settings and who can fix it", () => {
    const err = explainTriggerFailure(refused, at)!;
    expect(err.cause).toBe(refused);
    expect(err.message).toContain("`zl_users_ins`（迁移 0001_init.sql）");
    expect(err.message).toContain("错误 1419 ER_BINLOG_CREATE_ROUTINE_NEED_SUPER");
    expect(err.message).toContain("log_bin=ON");
    expect(err.message).toContain("log_bin_trust_function_creators=OFF");
    expect(err.message).toContain("DATABASE_ADMIN_URL=<管理员连接> npm run db:migrate");
    expect(err.message).toContain("数据库管理员");
  });

  it("keeps the app least-privileged: no root, no server variables changed by the app", () => {
    const { message } = explainTriggerFailure(refused, at)!;
    expect(message).toContain("应用不会自行修改全局参数");
    expect(message).not.toMatch(/SET GLOBAL|GRANT SUPER|root@|使用 root/);
  });

  it("says so when the settings could not be read", () => {
    expect(explainTriggerFailure(refused, { migration: "0013_coding_flow.sql", trigger: "zl_x" })!.message).toContain("log_bin=未知");
  });

  it("leaves every other error alone", () => {
    expect(explainTriggerFailure(Object.assign(new Error("denied"), { errno: 1142 }), at)).toBeNull();
    expect(explainTriggerFailure(new Error("network"), at)).toBeNull();
    expect(explainTriggerFailure(null, at)).toBeNull();
  });
});
