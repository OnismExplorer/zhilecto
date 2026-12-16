import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { dialect } from "@/lib/db";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
const run = promisify(execFile);
const dir = mkdtempSync(path.join(tmpdir(), "zl-backup-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const backup = () => run(process.execPath, ["--import", "tsx", "scripts/db-backup.ts", "--dir", dir, "--keep", "2"], { env: process.env });

describe("database backup script", () => {
  it("writes a checked backup that holds the data, and keeps only the newest ones", async () => {
    await createUser("backup-a");
    await createUser("backup-b");
    const { stdout } = await backup();
    expect(stdout).toMatch(/backup written: .*zhilecto-(sqlite|postgres)-\d{8}-\d{6}-\d{3}\.(db\.gz|dump)/);
    const [file] = readdirSync(dir);
    expect(file).not.toContain("partial");

    if (dialect() === "sqlite") {
      // The copy opens and holds the same accounts.
      const copy = path.join(dir, "restored.db");
      writeFileSync(copy, gunzipSync(readFileSync(path.join(dir, file))));
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(copy, { readOnly: true });
      const { n } = db.prepare("SELECT count(*) AS n FROM users WHERE email LIKE 'backup-%'").get() as { n: number };
      db.close();
      rmSync(copy);
      expect(n).toBe(2);
    } else {
      const { stdout: list } = await run("pg_restore", ["--list", path.join(dir, file)]);
      expect(list).toMatch(/TABLE DATA public users/);
      expect(list).toMatch(/TABLE DATA public server_errors/);
    }

    await backup();
    await backup();
    const kept = readdirSync(dir);
    expect(kept).toHaveLength(2);
    expect(kept).not.toContain(file);
  });

  it("fails without leaving a file behind", async () => {
    const env = dialect() === "sqlite" ? { ...process.env, SQLITE_PATH: "/nonexistent/dir/x.db" } : { ...process.env, BACKUP_DATABASE_URL: "postgres://nobody:wrong@127.0.0.1:1/none" };
    const before = readdirSync(dir).length;
    await expect(run(process.execPath, ["--import", "tsx", "scripts/db-backup.ts", "--dir", dir], { env })).rejects.toMatchObject({ stderr: expect.stringContaining("backup failed") });
    expect(readdirSync(dir)).toHaveLength(before);
    expect(readdirSync(dir).some((f) => f.includes("partial"))).toBe(false);
  });
});
