import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { dialect, withAdmin } from "@/lib/db";
import { backupState } from "@/features/system/backup-monitor";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();
const run = promisify(execFile);
const dir = mkdtempSync(path.join(tmpdir(), "zl-backup-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const backup = () => run(process.execPath, ["--import", "tsx", "scripts/db-backup.ts", "--dir", dir, "--keep", "2"], { env: process.env });
/** What each driver writes: a gzipped SQLite copy, a pg_dump custom archive, a gzipped mysqldump. */
const ARTIFACT = { sqlite: /zhilecto-sqlite-\d{8}-\d{6}-\d{3}\.db\.gz$/, postgres: /zhilecto-postgres-\d{8}-\d{6}-\d{3}\.dump$/, mysql: /zhilecto-mysql-\d{8}-\d{6}-\d{3}\.sql\.gz$/ };
/** Connection settings the script cannot use, per driver (nothing listens on port 1). */
const BROKEN = {
  sqlite: { SQLITE_PATH: "/nonexistent/dir/x.db" },
  postgres: { BACKUP_DATABASE_URL: "postgres://nobody:wrong@127.0.0.1:1/none" },
  mysql: { BACKUP_DATABASE_URL: "mysql://nobody:wrong@127.0.0.1:1/none" },
};

describe("database backup script", () => {
  it("writes a checked backup that holds the data, and keeps only the newest ones", async () => {
    await createUser("backup-a");
    await createUser("backup-b");
    const { stdout } = await backup();
    expect(stdout).toMatch(/backup written: /);
    const [file] = readdirSync(dir);
    expect(readdirSync(dir)).toHaveLength(1);
    expect(file).toMatch(ARTIFACT[dialect()]);
    expect(stdout).toContain(file);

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
    } else if (dialect() === "postgres") {
      const { stdout: list } = await run("pg_restore", ["--list", path.join(dir, file)]);
      expect(list).toMatch(/TABLE DATA public users/);
      expect(list).toMatch(/TABLE DATA public server_errors/);
    } else {
      // A complete mysqldump: the schema, both accounts' rows, and the closing line it writes last.
      const sql = gunzipSync(readFileSync(path.join(dir, file))).toString("utf8");
      expect(sql).toMatch(/CREATE TABLE `users`/);
      expect(sql).toMatch(/CREATE TABLE `server_errors`/);
      expect(sql).toMatch(/INSERT INTO `users`/);
      expect(new Set(sql.match(/backup-[ab]-[0-9a-f]{8}@test\.local/g)).size).toBe(2);
      expect(sql.trimEnd()).toMatch(/-- Dump completed( on [^\n]*)?$/);
    }

    await backup();
    await backup();
    const kept = readdirSync(dir);
    expect(kept).toHaveLength(2);
    expect(kept).not.toContain(file);
  });

  it("copies the backup to S3-compatible storage, keeps the newest there, and says when that failed", async () => {
    const own = mkdtempSync(path.join(tmpdir(), "zl-backup-s3-"));
    const objects = new Map<string, Buffer>([["site/zhilecto-sqlite-20200101-000000-000.db.gz", Buffer.from("old")], ["site/zhilecto-notes.txt", Buffer.from("mine")]]);
    let refuse = false;
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const url = new URL(req.url!, "http://s3");
      const key = decodeURIComponent(url.pathname.replace("/backups/", ""));
      if (refuse) return res.writeHead(403).end("<Error><Code>AccessDenied</Code><Message>no</Message></Error>");
      if (req.method === "PUT") objects.set(key, Buffer.concat(chunks));
      if (req.method === "DELETE") objects.delete(key);
      if (req.method === "HEAD") return res.writeHead(200, { "Content-Length": objects.get(key)!.length }).end();
      res.end(req.method === "GET" ? `<R>${[...objects.keys()].filter((k) => k.startsWith(url.searchParams.get("prefix")!)).map((k) => `<Key>${k}</Key>`).join("")}</R>` : undefined);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const env = { ...process.env, BACKUP_S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, BACKUP_S3_BUCKET: "backups", BACKUP_S3_PREFIX: "site", BACKUP_S3_KEEP: "1", BACKUP_S3_ACCESS_KEY_ID: "id", BACKUP_S3_SECRET_ACCESS_KEY: "top-secret" };
    const go = () => run(process.execPath, ["--import", "tsx", "scripts/db-backup.ts", "--dir", own], { env });
    const last = async () => (await withAdmin((tx) => backupState(tx))).last!;
    try {
      const { stdout } = await go();
      const [file] = readdirSync(own);
      expect(stdout).toContain(`copied to backups/site/${file} (1 backup(s) there)`);
      expect([...objects.keys()].sort()).toEqual([`site/${file}`, "site/zhilecto-notes.txt"].sort());
      expect(objects.get(`site/${file}`)!.equals(readFileSync(path.join(own, file)))).toBe(true);
      expect(await last()).toMatchObject({ ok: true, detail: { file, remote: { bucket: "backups", key: `site/${file}`, kept: 1 } } });

      refuse = true;
      const failed = await go().then(() => null, (e: { stdout: string; stderr: string }) => e);
      expect(failed?.stderr).toMatch(/backup failed: the backup is on this machine only.*AccessDenied/);
      expect(`${failed?.stderr}${failed?.stdout}`).not.toContain("top-secret");
      expect(readdirSync(own)).toHaveLength(2);
      // The page shows the failure, and the last backup that was complete.
      expect(await last()).toMatchObject({ ok: false, error: expect.stringContaining("AccessDenied"), detail: { file } });
    } finally {
      server.close();
      rmSync(own, { recursive: true, force: true });
    }
  });

  it("fails without leaving a file behind", async () => {
    // A directory of its own: if the test above ran out of time, its backup may still be writing
    // a .partial into the shared one, which says nothing about this failed run.
    const own = mkdtempSync(path.join(tmpdir(), "zl-backup-fail-"));
    try {
      const env = { ...process.env, ...BROKEN[dialect()] };
      await expect(run(process.execPath, ["--import", "tsx", "scripts/db-backup.ts", "--dir", own], { env })).rejects.toMatchObject({ stderr: expect.stringContaining("backup failed") });
      expect(readdirSync(own)).toEqual([]);
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  });
});
