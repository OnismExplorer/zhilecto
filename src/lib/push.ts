import "server-only";
import { createPrivateKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { supportContact } from "./support";

/**
 * Web Push (RFC 8030) with VAPID (RFC 8292), payload-free: the service worker asks the app what
 * to show, so nothing has to be encrypted for the push service. Keys come from
 * PUSH_VAPID_PUBLIC_KEY / PUSH_VAPID_PRIVATE_KEY (base64url, generate with `npm run push:keys`);
 * without them a key pair is created once in ./data/vapid-keys.json (single-instance setups).
 * Every push also names a contact for the push service (the JWT `sub`; see pushSubject).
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

/**
 * Host names nobody outside can reach or write to. Apple's push service turns such a contact down
 * (403 BadJwtToken for mailto:…@zhilecto.local), so it is never sent.
 */
function publicHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) || /^[\d.]+$/.test(h)) return false; // also IP literals
  return !/\.(local|localhost|localdomain|test|invalid|example|internal|intranet|lan|home\.arpa)$/.test(h);
}
/** The documentation domains: fine when a deployer writes them, never guessed from a sample value. */
const placeholder = (host: string) => /(^|\.)example\.(com|net|org)$/i.test(host);

function contactUri(raw: string): { uri: string; host: string } | null {
  const v = /^[^\s@:]+@[^\s@]+$/.test(raw) ? `mailto:${raw}` : raw;
  const mail = /^mailto:([^\s@?]+)@([^\s@?]+)$/i.exec(v);
  if (mail) return publicHost(mail[2]) ? { uri: `mailto:${mail[1]}@${mail[2]}`, host: mail[2] } : null;
  try {
    const url = new URL(v);
    return url.protocol === "https:" && !url.username && !url.password && publicHost(url.hostname) ? { uri: url.origin, host: url.hostname } : null;
  } catch {
    return null;
  }
}

export type PushSubject = { subject: string; from: "PUSH_SUBJECT" | "SUPPORT_CONTACT" | "APP_URL" } | { subject: null; problem: string };

/**
 * Who the push services can contact about this site's notifications (VAPID `sub`, RFC 8292): a
 * mailto: address or an https: page. PUSH_SUBJECT wins whenever it is set; it is not replaced by
 * a guess when it is unusable. Without it, SUPPORT_CONTACT (an email address) or a public https
 * APP_URL is used if it passes the same check; otherwise nothing is sent.
 */
type ContactEnv = Readonly<Record<string, string | undefined>>;
export function pushSubject(env: ContactEnv = process.env): PushSubject {
  const explicit = env.PUSH_SUBJECT?.trim();
  if (explicit) {
    const c = contactUri(explicit);
    return c
      ? { subject: c.uri, from: "PUSH_SUBJECT" }
      : { subject: null, problem: "PUSH_SUBJECT 不可用：需要 mailto:能收信的邮箱 或 https:// 公网网址，不能是 .local、localhost 或内网地址" };
  }
  const support = supportContact(env.SUPPORT_CONTACT);
  if (support?.href?.startsWith("mailto:")) {
    const c = contactUri(support.href);
    if (c && !placeholder(c.host)) return { subject: c.uri, from: "SUPPORT_CONTACT" };
  }
  const app = env.APP_URL?.trim();
  if (app) {
    const c = contactUri(app);
    if (c && c.uri.startsWith("https:") && !placeholder(c.host)) return { subject: c.uri, from: "APP_URL" };
  }
  return { subject: null, problem: "没有配置推送联系人：请设置 PUSH_SUBJECT=mailto:能收信的邮箱（Safari 必需）" };
}

/** ES256 JWT for the push service of `endpoint`; null without keys or a usable contact. */
export function vapidJwt(endpoint: string, now = Date.now()): string | null {
  const k = loadKeys();
  const { subject } = pushSubject();
  if (!k || !subject) return null;
  const enc = (o: object) => b64u(Buffer.from(JSON.stringify(o)));
  const head = enc({ typ: "JWT", alg: "ES256" });
  const body = enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject });
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key: k.key, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64u(sig)}`;
}

export type PushOutcome = "sent" | "gone" | "failed";
/** `problem` holds only non-sensitive facts (service host, HTTP status, its reason code), never the endpoint path or the token. */
export type PushDelivery = { outcome: PushOutcome; problem?: string };

/** The push service's own reason code (Apple: {"reason":"BadJwtToken"}), when it gives a plain one. */
async function reasonCode(res: Response): Promise<string | null> {
  try {
    const body = JSON.parse((await res.text()).slice(0, 2000)) as { reason?: unknown; error?: unknown };
    const code = typeof body.reason === "string" ? body.reason : typeof body.error === "string" ? body.error : null;
    return code && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** Sends a payload-free push; "gone" means the subscription should be removed. */
export async function deliverPush(endpoint: string): Promise<PushDelivery> {
  let host = "推送服务";
  try {
    host = new URL(endpoint).host;
  } catch {
    return { outcome: "failed", problem: "订阅地址无效" };
  }
  const fail = (problem: string): PushDelivery => {
    console.warn(`push not sent: ${problem}`);
    return { outcome: "failed", problem };
  };
  if (!vapidPublicKey()) return fail("服务器没有推送密钥");
  const subject = pushSubject();
  if (subject.subject === null) return fail(subject.problem);
  const jwt = vapidJwt(endpoint);
  const pub = vapidPublicKey();
  if (!jwt || !pub) return fail("服务器没有推送密钥");
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { TTL: "43200", Urgency: "normal", Authorization: `vapid t=${jwt}, k=${pub}`, "Content-Length": "0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return { outcome: "gone" };
    if (res.ok) return { outcome: "sent" };
    const reason = await reasonCode(res);
    const identity = res.status === 401 || res.status === 403 ? "，请检查 PUSH_SUBJECT 与 VAPID 密钥" : "";
    return fail(`${host} 返回 HTTP ${res.status}${reason ? ` ${reason}` : ""}${identity}`);
  } catch {
    return fail(`连接 ${host} 失败或超时`);
  }
}

export async function sendPush(endpoint: string): Promise<PushOutcome> {
  return (await deliverPush(endpoint)).outcome;
}

/** For tests: forget the loaded key pair. */
export function resetPushKeysForTesting() {
  cached = undefined;
}
