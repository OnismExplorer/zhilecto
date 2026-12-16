import { describe, expect, it } from "vitest";
import { withAdmin } from "@/lib/db";
import { listErrors, recordError } from "@/lib/error-log";
import { adminListErrors, adminRecentErrors, clearErrorLog } from "@/features/admin/errors";
import { listAudit } from "@/features/admin/audit";
import { onRequestError } from "@/instrumentation";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

async function makeAdmin() {
  const id = await createUser("admin");
  await withAdmin((tx) => tx`INSERT INTO system_administrators (user_id) VALUES (${id})`);
  return id;
}

describe("error log", () => {
  it("keeps request errors under their digest and finds them by number, text or kind", async () => {
    await withAdmin((tx) => tx`DELETE FROM server_errors`);
    process.env.NEXT_RUNTIME = "nodejs";
    const err = Object.assign(new Error("table exploded"), { digest: "4242424242" });
    await onRequestError(err, { path: "/questions/abc?x=1", method: "GET" }, { routePath: "/questions/[id]", routeType: "render" });
    // Expected control flow is not logged.
    await onRequestError(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" }), { path: "/x", method: "GET" }, { routePath: "/x", routeType: "render" });
    await recordError({ kind: "csp", message: "script-src-elem 拦截了 https://evil.example/x.js", path: "/today" });

    const all = await withAdmin((tx) => listErrors(tx, {}));
    expect(all.total).toBe(2);
    const byDigest = await withAdmin((tx) => listErrors(tx, { q: "4242424242" }));
    expect(byDigest.rows).toHaveLength(1);
    expect(byDigest.rows[0]).toMatchObject({ kind: "server", message: "Error: table exploded", path: "/questions/abc?x=1", method: "GET", route: "render /questions/[id]" });
    expect(byDigest.rows[0].detail).toContain("table exploded");
    expect(byDigest.rows[0].occurredAt).toBeInstanceOf(Date);
    expect((await withAdmin((tx) => listErrors(tx, { q: "EVIL.example" }))).total).toBe(1);
    expect((await withAdmin((tx) => listErrors(tx, { kind: "csp" }))).rows[0].kind).toBe("csp");
    expect((await withAdmin((tx) => listErrors(tx, { q: "100%_" }))).total).toBe(0);
  });

  it("cuts long values to fit", async () => {
    await withAdmin((tx) => tx`DELETE FROM server_errors`);
    expect(await recordError({ kind: "server", message: "x".repeat(5000), detail: "y".repeat(50_000), path: "/p".repeat(2000), method: "PROPFINDX!!", route: "r".repeat(500) })).toBe(true);
    const [row] = (await withAdmin((tx) => listErrors(tx, {}))).rows;
    expect(row.message.length).toBe(2000);
    expect(row.detail!.length).toBe(20000);
    expect(row.path!.length).toBe(2000);
  });

  it("is for administrators only; clearing it is audited", async () => {
    await withAdmin((tx) => tx`DELETE FROM server_errors`);
    const admin = await makeAdmin();
    const user = await createUser();
    await recordError({ kind: "server", message: "boom" });
    await expect(adminListErrors(user, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(clearErrorLog(user)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await adminRecentErrors(admin)).toEqual({ server: 1, csp: 0 });
    expect(await clearErrorLog(admin)).toBe(1);
    expect((await adminListErrors(admin, {})).total).toBe(0);
    const log = await withAdmin((tx) => listAudit(tx, { action: "errors.clear" }));
    expect(log.rows[0]).toMatchObject({ actorId: admin, detail: { entries: 1 } });
  });
});
