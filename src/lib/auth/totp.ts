/**
 * Time-based one-time passwords (RFC 6238 over RFC 4226): the six digits an authenticator app
 * (Google Authenticator, Microsoft Authenticator, 1Password, …) shows, from a shared secret and
 * the time in 30-second steps. HMAC-SHA1, as every app supports. No `server-only` marker so the
 * unit tests can import it; only the server uses it.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP_PERIOD = 30;
export const TOTP_DIGITS = 6;
/** Codes one step either side of now are accepted: clocks drift and typing takes time. */
const WINDOW = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array) {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string) {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("invalid base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new secret: 20 random bytes (160 bits, as RFC 4226 recommends), in base32. */
export function newTotpSecret() {
  return base32Encode(randomBytes(20));
}

/** The code for one time step (HOTP with the step as counter). */
export function hotp(secret: Buffer, counter: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** TOTP_DIGITS;
  return String(n).padStart(TOTP_DIGITS, "0");
}

export const totpStep = (now: number) => Math.floor(now / 1000 / TOTP_PERIOD);

export function totp(secretBase32: string, now = Date.now()) {
  return hotp(base32Decode(secretBase32), totpStep(now));
}

/**
 * The time step `code` belongs to (within the window around `now`), or null. The caller refuses a
 * step it has already accepted, so a code cannot be used twice.
 */
export function matchTotp(secretBase32: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = base32Decode(secretBase32);
  const step = totpStep(now);
  let found: number | null = null;
  // Every candidate is compared (no early exit), in constant time.
  for (let d = -WINDOW; d <= WINDOW; d++) {
    if (timingSafeEqual(Buffer.from(hotp(secret, step + d)), Buffer.from(code))) found ??= step + d;
  }
  return found;
}

/** The otpauth:// link an authenticator app reads from the QR code. */
export function totpUri(secretBase32: string, account: string, issuer = "知拾") {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const q = new URLSearchParams({ secret: secretBase32, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD) });
  return `otpauth://totp/${label}?${q}`;
}
