import { describe, expect, it } from "vitest";
import { allowPublicKeyRetrieval } from "@/lib/db/mysql-options";

describe("MySQL public key retrieval", () => {
  it("is allowed on a plain connection unless the URL refuses it, and not needed over TLS", () => {
    const base = "mysql://app:p%40ss@db.internal:3306/zhilecto";
    expect(allowPublicKeyRetrieval(base)).toBe(true);
    expect(allowPublicKeyRetrieval(`${base}?allowPublicKeyRetrieval=false`)).toBe(false);
    expect(allowPublicKeyRetrieval(`${base}?ssl=${encodeURIComponent('{"rejectUnauthorized":true}')}`)).toBe(false);
    expect(allowPublicKeyRetrieval(`${base}?ssl=${encodeURIComponent("{}")}&allowPublicKeyRetrieval=true`)).toBe(true);
  });
});
