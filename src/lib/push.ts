import "server-only";
import { createPrivateKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Web Push (RFC 8030) with VAPID (RFC 8292), payload-free: the service worker asks the app what
 * to show, so nothing has to be encrypted for the push service. Keys come from
 * PUSH_VAPID_PUBLIC_KEY / PUSH_VAPID_PRIVATE_KEY (base64url, generate with `npm run push:keys`);
 * without them a key pair is created once in ./data/vapid-keys.json (single-instance setups).
 */
type Keys = { publicKey: string; privateKey: string };

const b64u = (buf: Buffer) => buf.toString("base64url");

export function generateVapidKeys(): Keys {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, "base64url"), Buffer.from(pub.y!, "base64url")]);
  return { publicKey: b64u(raw), privateKey: priv.d! };
}

let cached: (Keys & { key: KeyObject }) | null | undefined;

function loadKeys(): (Keys & { key: KeyObject }) | null {
  if (cached !== undefined) return cached;
  let keys: Keys | null = null;
  if (process.env.PUSH_VAPID_PUBLIC_KEY && process.env.PUSH_VAPID_PRIVATE_KEY) {
    keys = { publicKey: process.env.PUSH_VAPID_PUBLIC_KEY, privateKey: process.env.PUSH_VAPID_PRIVATE_KEY };
  } else if (process.env.PUSH_DISABLED !== "1") {
    const file = path.resolve(process.env.PUSH_KEYS_FILE ?? "data/vapid-keys.json");
    try {
      if (existsSync(file)) keys = JSON.parse(readFileSync(file, "utf8")) as Keys;
      else {
        keys = generateVapidKeys();
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
      }
    } catch {
      keys = null;
    }
  }
  if (!keys) return (cached = null);
  const pub = Buffer.from(keys.publicKey, "base64url");
  const key = createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: keys.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: "jwk",
  });
  return (cached = { ...keys, key });
}

export function vapidPublicKey(): string | null {
  return loadKeys()?.publicKey ?? null;
}

/** ES256 JWT for the push service of `endpoint`. */
export function vapidJwt(endpoint: string, now = Date.now()): string | null {
  const k = loadKeys();
  if (!k) return null;
  const enc = (o: object) => b64u(Buffer.from(JSON.stringify(o)));
  const head = enc({ typ: "JWT", alg: "ES256" });
  const body = enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: process.env.PUSH_SUBJECT ?? "mailto:admin@zhilecto.local" });
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key: k.key, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64u(sig)}`;
}

export type PushOutcome = "sent" | "gone" | "failed";

/** Sends a payload-free push; "gone" means the subscription should be removed. */
export async function sendPush(endpoint: string): Promise<PushOutcome> {
  const jwt = vapidJwt(endpoint);
  const pub = vapidPublicKey();
  if (!jwt || !pub) return "failed";
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { TTL: "43200", Urgency: "normal", Authorization: `vapid t=${jwt}, k=${pub}`, "Content-Length": "0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

/** For tests: forget the loaded key pair. */
export function resetPushKeysForTesting() {
  cached = undefined;
}
