/**
 * Prints a VAPID key pair for study reminders (Web Push):
 *   npx tsx scripts/push-keys.ts   →  PUSH_VAPID_PUBLIC_KEY=… / PUSH_VAPID_PRIVATE_KEY=…
 */
import { generateKeyPairSync } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "jwk" });
const priv = privateKey.export({ format: "jwk" });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, "base64url"), Buffer.from(pub.y!, "base64url")]);
console.log(`PUSH_VAPID_PUBLIC_KEY=${raw.toString("base64url")}`);
console.log(`PUSH_VAPID_PRIVATE_KEY=${priv.d}`);
// A real address on a public domain: Safari refuses .local / localhost contacts (403 BadJwtToken).
console.log("PUSH_SUBJECT=mailto:<an address you read, e.g. ops@your-domain.com>");
