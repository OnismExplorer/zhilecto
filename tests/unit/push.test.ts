import { createPublicKey, verify } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deliverPush, generateVapidKeys, pushSubject, resetPushKeysForTesting, vapidJwt, vapidPublicKey } from "@/lib/push";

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

describe("the push contact (VAPID sub)", () => {
  it("uses PUSH_SUBJECT when set, and never swaps an unusable one for a guess", () => {
    const support = { SUPPORT_CONTACT: "ops@study.example.edu", APP_URL: "https://study.example.edu" };
    expect(pushSubject({ PUSH_SUBJECT: "mailto:qa@example.com", ...support })).toEqual({ subject: "mailto:qa@example.com", from: "PUSH_SUBJECT" });
    expect(pushSubject({ PUSH_SUBJECT: " qa@study.example.edu " })).toEqual({ subject: "mailto:qa@study.example.edu", from: "PUSH_SUBJECT" });
    expect(pushSubject({ PUSH_SUBJECT: "https://study.example.edu/contact" })).toEqual({ subject: "https://study.example.edu", from: "PUSH_SUBJECT" });
    // The old default, which Apple answers with 403 BadJwtToken.
    for (const bad of ["mailto:admin@study.local", "mailto:me@localhost", "http://study.example.edu", "https://192.0.2.5", "mailto:<an address you read, e.g. ops@your-domain.com>"]) {
      expect(pushSubject({ PUSH_SUBJECT: bad, ...support })).toMatchObject({ subject: null, problem: expect.stringContaining("PUSH_SUBJECT 不可用") });
    }
  });

  it("otherwise falls back to a real support email, then a public https APP_URL, or to nothing", () => {
    expect(pushSubject({ SUPPORT_CONTACT: "ops@study.example.edu", APP_URL: "https://study.example.edu" })).toEqual({ subject: "mailto:ops@study.example.edu", from: "SUPPORT_CONTACT" });
    // A WeChat ID, the sample address, or a local one is not a contact for a push service.
    for (const SUPPORT_CONTACT of ["微信 test-contact", "admin@example.com", "admin@study.local", "https://study.example.edu/help"]) {
      expect(pushSubject({ SUPPORT_CONTACT, APP_URL: "https://learn.study.example.edu/" })).toEqual({ subject: "https://learn.study.example.edu", from: "APP_URL" });
    }
    for (const APP_URL of [undefined, "http://study.example.edu", "https://localhost:3000", "https://study.local", "https://example.com"]) {
      expect(pushSubject({ APP_URL })).toMatchObject({ subject: null, problem: expect.stringContaining("PUSH_SUBJECT") });
    }
  });
});

describe("sending a push", () => {
  const ENV = ["PUSH_VAPID_PUBLIC_KEY", "PUSH_VAPID_PRIVATE_KEY", "PUSH_SUBJECT", "SUPPORT_CONTACT", "APP_URL"] as const;
  const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  const endpoint = "https://web.push.apple.com/QGuF-secret-device-token";
  function setup(subject?: string) {
    const keys = generateVapidKeys();
    for (const k of ENV) delete process.env[k];
    process.env.PUSH_VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.PUSH_VAPID_PRIVATE_KEY = keys.privateKey;
    if (subject) process.env.PUSH_SUBJECT = subject;
    resetPushKeysForTesting();
    return { warn: vi.spyOn(console, "warn").mockImplementation(() => {}) };
  }
  afterEach(() => {
    for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
    resetPushKeysForTesting();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports the service's status and reason, without the endpoint or the token", async () => {
    const { warn } = setup("mailto:qa@study.example.edu");
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      const sub = JSON.parse(Buffer.from(auth.split(".")[1], "base64url").toString()).sub;
      expect(sub).toBe("mailto:qa@study.example.edu");
      return new Response(JSON.stringify({ reason: "BadJwtToken" }), { status: 403 });
    });
    vi.stubGlobal("fetch", fetch);
    const result = await deliverPush(endpoint);
    expect(result).toEqual({ outcome: "failed", problem: expect.stringContaining("web.push.apple.com 返回 HTTP 403 BadJwtToken") });
    const auth = (fetch.mock.calls[0][1].headers as Record<string, string>).Authorization;
    const logged = warn.mock.calls.flat().join(" ");
    for (const text of [result.problem!, logged]) {
      expect(text).not.toContain("secret-device-token");
      expect(text).not.toContain(auth.slice(8, 60));
    }
    expect(logged).toContain("HTTP 403 BadJwtToken");

    fetch.mockResolvedValueOnce(new Response(null, { status: 201 }));
    await expect(deliverPush(endpoint)).resolves.toEqual({ outcome: "sent" });
  });

  it("does not call the service without a usable contact", async () => {
    setup("mailto:admin@study.local");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(deliverPush(endpoint)).resolves.toMatchObject({ outcome: "failed", problem: expect.stringContaining("PUSH_SUBJECT 不可用") });
    expect(fetch).not.toHaveBeenCalled();
  });
});
