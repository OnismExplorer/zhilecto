/**
 * Whether a MySQL connection may ask the server for its RSA public key.
 *
 * MySQL 8 signs in with caching_sha2_password: over a plain (non-TLS) connection, when the server
 * has not cached the password (after a restart, for one), the client sends it encrypted with the
 * server's public key, which it asks the server for. mysql2 did that by itself before 3.26; since
 * then it must be allowed. A connection that cannot do it fails to sign in.
 *
 * Kept as before by default (an internal network without TLS, e.g. 微信云托管). The URL decides
 * when it says: `?allowPublicKeyRetrieval=false` refuses (then use TLS, `ssl`, or pass the key);
 * with `ssl` set the password travels over TLS and the key is not needed.
 */
export function allowPublicKeyRetrieval(uri: string): boolean {
  const q = new URL(uri).searchParams;
  const asked = q.get("allowPublicKeyRetrieval");
  if (asked !== null) return asked === "true";
  return !q.has("ssl");
}
