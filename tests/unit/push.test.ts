import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateVapidKeys, resetPushKeysForTesting, vapidJwt, vapidPublicKey } from "@/lib/push";

describe("VAPID", () => {
  it("signs an ES256 token for the push service origin that verifies with the public key", () => {
    const keys = generateVapidKeys();
    process.env.PUSH_VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.PUSH_VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.PUSH_SUBJECT = "mailto:test@example.com";
    resetPushKeysForTesting();
    expect(vapidPublicKey()).toBe(keys.publicKey);
    const jwt = vapidJwt("https://push.example.com/send/abc", Date.UTC(2026, 0, 1))!;
    const [h, b, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(Buffer.from(b, "base64url").toString())).toMatchObject({ aud: "https://push.example.com", sub: "mailto:test@example.com", exp: Date.UTC(2026, 0, 1) / 1000 + 43200 });
    const raw = Buffer.from(keys.publicKey, "base64url");
    const pub = createPublicKey({ key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") }, format: "jwk" });
    expect(verify("sha256", Buffer.from(`${h}.${b}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
    delete process.env.PUSH_VAPID_PUBLIC_KEY;
    delete process.env.PUSH_VAPID_PRIVATE_KEY;
    resetPushKeysForTesting();
  });
});
