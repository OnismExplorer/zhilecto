import "server-only";
/**
 * Secrets kept in the database encrypted (AES-256-GCM): AI provider keys and two-step
 * verification secrets. The key is AI_CONFIG_SECRET (hashed), or else a random key in a file
 * beside the SQLite database (`ai-config.key`, its name from when only AI keys used it).
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

function key() {
  const configured = process.env.AI_CONFIG_SECRET?.trim();
  if (configured) return createHash("sha256").update(configured).digest();
  const file = path.join(process.env.AI_CONFIG_KEY_DIR || path.dirname(process.env.SQLITE_PATH || "data/zhilecto.db"), "ai-config.key");
  mkdirSync(path.dirname(file), { recursive: true });
  try { writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  const bytes = readFileSync(file);
  if (bytes.length !== 32) throw new Error("Invalid AI configuration encryption key");
  return bytes;
}

export function encryptSecret(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((v) => v.toString("base64url")).join(".");
}

export function decryptSecret(secret: string) {
  const [iv, tag, data] = secret.split(".").map((v) => Buffer.from(v, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", key(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
}

/**
 * A signature for a link that acts without signing in (e.g. unsubscribing from emails): HMAC of
 * the purpose and value under a key derived from the same secret. Not stored anywhere.
 */
export function signLink(purpose: string, value: string) {
  const k = createHash("sha256").update("zl-link:").update(key()).digest();
  return createHmac("sha256", k).update(`${purpose}\n${value}`).digest("base64url").slice(0, 32);
}

export function verifyLink(purpose: string, value: string, signature: string) {
  const expected = Buffer.from(signLink(purpose, value));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
