import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { isIP } from "node:net";

/**
 * Fetches a public HTTPS resource on the user's behalf without letting the server be used to
 * reach internal networks (SSRF): every connection — including redirects — is made only to
 * addresses that are publicly routable, checked at connect time so DNS rebinding cannot
 * switch the target after validation. Responses are size- and time-limited.
 */

function ipv4Private(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** True for loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return ipv4Private(ip);
  if (kind !== 6) return true;
  const v = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return ipv4Private(mapped[1]);
  return (
    v === "::" ||
    v === "::1" ||
    v.startsWith("fc") ||
    v.startsWith("fd") ||
    /^fe[89ab]/.test(v) ||
    v.startsWith("ff") ||
    v.startsWith("64:ff9b:") ||
    v.startsWith("2001:db8")
  );
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

function guardedLookup(hostname: string, options: object, cb: LookupCb) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err, "");
    const list = addresses as LookupAddress[];
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (!list.length || bad) {
      const e = new Error(`blocked address for ${hostname}`) as NodeJS.ErrnoException;
      e.code = "EBLOCKED";
      return cb(e, "");
    }
    const all = (options as { all?: boolean }).all;
    if (all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

export class SafeFetchError extends Error {}

export async function safeFetchBytes(
  url: string,
  { maxBytes, timeoutMs = 10_000, accept = "image/*", agent = "zhilecto-image-archiver/1.0" }: { maxBytes: number; timeoutMs?: number; accept?: string; agent?: string },
  redirects = 3,
): Promise<{ bytes: Uint8Array; contentType: string | null; finalUrl: string }> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new SafeFetchError("链接无效");
  }
  if (u.protocol !== "https:") throw new SafeFetchError("只支持 https:// 开头的链接");
  if (u.username || u.password) throw new SafeFetchError("链接包含凭据");
  if (isIP(u.hostname.replace(/^\[|\]$/g, "")) && isPrivateAddress(u.hostname.replace(/^\[|\]$/g, ""))) {
    throw new SafeFetchError("不允许访问内网地址");
  }
  return new Promise((resolve, reject) => {
    const req = request(
      u,
      {
        method: "GET",
        lookup: guardedLookup as never,
        headers: { Accept: accept, "User-Agent": agent },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirects <= 0) return reject(new SafeFetchError("重定向次数过多"));
          const next = new URL(res.headers.location, u).toString();
          return safeFetchBytes(next, { maxBytes, timeoutMs, accept, agent }, redirects - 1).then(resolve, reject);
        }
        if (status !== 200) {
          res.resume();
          return reject(new SafeFetchError(`服务器返回 ${status}`));
        }
        const declared = Number(res.headers["content-length"] ?? 0);
        if (declared > maxBytes) {
          res.destroy();
          return reject(new SafeFetchError("文件过大"));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            res.destroy();
            reject(new SafeFetchError("文件过大"));
          } else chunks.push(c);
        });
        res.on("end", () =>
          resolve({ bytes: new Uint8Array(Buffer.concat(chunks)), contentType: res.headers["content-type"] ?? null, finalUrl: u.toString() }),
        );
        res.on("error", (e) => reject(new SafeFetchError(e.message)));
      },
    );
    req.on("timeout", () => req.destroy(new SafeFetchError("请求超时")));
    req.on("error", (e) =>
      reject(e instanceof SafeFetchError ? e : new SafeFetchError((e as NodeJS.ErrnoException).code === "EBLOCKED" ? "不允许访问内网地址" : "无法下载")),
    );
    req.end();
  });
}
