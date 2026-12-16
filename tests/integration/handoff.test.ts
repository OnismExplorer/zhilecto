import { describe, expect, it } from "vitest";
import { withAdmin } from "@/lib/db";
import { createHandoff, HANDOFF_TTL_MS, isTicket, redeemHandoff } from "@/features/auth/handoff";
import { createUser, setupCleanDatabase } from "./helpers";

setupCleanDatabase();

describe("mini program sign-in handoff", () => {
  it("redeems a ticket once, for the side it was made for", async () => {
    const u = await createUser();
    const ticket = await createHandoff(u, "native");
    expect(isTicket(ticket)).toBe(true);
    expect(await redeemHandoff(ticket, "native")).toBe(u);
    expect(await redeemHandoff(ticket, "native")).toBeNull();

    // A ticket for the web-view is spent by a native redeem attempt, not honoured.
    const web = await createHandoff(u, "web");
    expect(await redeemHandoff(web, "native")).toBeNull();
    expect(await redeemHandoff(web, "web")).toBeNull();
  });

  it("refuses expired, unknown and malformed tickets, and tickets of disabled users", async () => {
    const u = await createUser();
    const stale = await createHandoff(u, "web");
    await withAdmin((tx) => tx`UPDATE auth_handoffs SET expires_at = ${new Date(Date.now() - HANDOFF_TTL_MS)}`);
    expect(await redeemHandoff(stale, "web")).toBeNull();

    expect(await redeemHandoff("A".repeat(43), "web")).toBeNull();
    expect(await redeemHandoff("short", "web")).toBeNull();

    const disabled = await createHandoff(u, "native");
    await withAdmin((tx) => tx`UPDATE users SET disabled_at = ${new Date()} WHERE id = ${u}`);
    expect(await redeemHandoff(disabled, "native")).toBeNull();
  });

  it("stores only a hash of the ticket", async () => {
    const u = await createUser();
    const ticket = await createHandoff(u, "native");
    const rows = await withAdmin((tx) => tx<{ tokenHash: string }[]>`SELECT token_hash FROM auth_handoffs`);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toContain(ticket);
  });
});
