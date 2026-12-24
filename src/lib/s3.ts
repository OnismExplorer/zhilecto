// No `server-only` marker: scripts/db-backup.ts uses it.
import { createHash, createHmac } from "node:crypto";
import { open } from "node:fs/promises";

/**
 * As much of S3 as backups need, for any compatible storage (AWS S3, Cloudflare R2, MinIO, 阿里云
 * OSS, 腾讯云 COS, …): put a file, look at it, list and delete. Requests are signed with AWS
 * Signature Version 4; the hash of every body is part of the signature, so the storage refuses
 * bytes that were damaged on the way.
 */
export type S3Config = {
  endpoint: URL;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** https://host/bucket/key rather than https://bucket.host/key. */
  pathStyle: boolean;
};

export class S3Error extends Error {
  constructor(message: string, readonly status: number, readonly code = "") {
    super(message);
  }
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
/** encodeURIComponent leaves these alone, S3 does not. */
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function objectUrl(c: Pick<S3Config, "endpoint" | "bucket" | "pathStyle">, key = "", query: Record<string, string> = {}): URL {
  const url = new URL(c.endpoint);
  const base = url.pathname.replace(/\/+$/, "");
  if (!c.pathStyle) url.hostname = `${c.bucket}.${url.hostname}`;
  url.pathname = `${base}${c.pathStyle ? `/${encode(c.bucket)}` : ""}/${key.split("/").map(encode).join("/")}`;
  url.search = Object.keys(query).sort().map((k) => `${encode(k)}=${encode(query[k])}`).join("&");
  return url;
}

/** The request's headers with its signature (AWS Signature Version 4, service s3). */
export function signRequest(c: Pick<S3Config, "region" | "accessKeyId" | "secretAccessKey" | "sessionToken">, r: { method: string; url: URL; headers?: Record<string, string>; payloadHash: string; at?: Date }): Record<string, string> {
  const time = (r.at ?? new Date()).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = time.slice(0, 8);
  const headers: Record<string, string> = {
    ...Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v.trim()])),
    host: r.url.host,
    "x-amz-content-sha256": r.payloadHash,
    "x-amz-date": time,
    ...(c.sessionToken ? { "x-amz-security-token": c.sessionToken } : {}),
  };
  const names = Object.keys(headers).sort();
  const canonical = [r.method, r.url.pathname, r.url.search.slice(1), ...names.map((n) => `${n}:${headers[n]}`), "", names.join(";"), r.payloadHash].join("\n");
  const scope = `${day}/${c.region}/s3/aws4_request`;
  const key = hmac(hmac(hmac(hmac(`AWS4${c.secretAccessKey}`, day), c.region), "s3"), "aws4_request");
  const signature = hmac(key, ["AWS4-HMAC-SHA256", time, scope, sha256(canonical)].join("\n")).toString("hex");
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => (dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : (ENTITIES[name] ?? all)));
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, "g"))].map((m) => unescapeXml(m[1]));

type Options = { /** Waits before the second and third attempts. */ retryMs?: number[]; timeoutMs?: number; /** Files up to this size go in one request, larger ones in parts of it. */ partBytes?: number };

export function s3Client(c: S3Config, { retryMs = [1000, 5000], timeoutMs = 10 * 60_000, partBytes = 32 * 1024 * 1024 }: Options = {}) {
  async function once(method: string, key: string, query: Record<string, string>, body?: Uint8Array): Promise<{ headers: Headers; text: string }> {
    const url = objectUrl(c, key, query);
    // fetch() sets Host itself.
    const { host: _host, ...headers } = signRequest(c, { method, url, payloadHash: sha256(body ?? ""), headers: body ? { "content-type": "application/octet-stream" } : {} });
    let res: Response, text: string;
    try {
      res = await fetch(url, { method, headers, body: body as BodyInit | undefined, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      throw new S3Error(`${url.host}: ${cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : err)}`, 0);
    }
    // Completing an upload in parts may answer 200 with an error inside.
    const [code] = /<Error>/.test(text) ? tags(text, "Code") : [];
    if (res.ok && !code) return { headers: res.headers, text };
    const [message] = tags(text, "Message");
    throw new S3Error([`${url.host}: HTTP ${res.status}`, code, message].filter(Boolean).join(" ").slice(0, 400), res.status, code);
  }
  async function request(method: string, key: string, query: Record<string, string> = {}, body?: Uint8Array) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await once(method, key, query, body);
      } catch (err) {
        const s = err instanceof S3Error ? err.status : -1;
        const passing = s === 0 || s === 200 || s === 408 || s === 429 || s >= 500;
        if (!passing || attempt >= retryMs.length) throw err;
        await new Promise((r) => setTimeout(r, retryMs[attempt]));
      }
    }
  }

  return {
    /** Uploads a file and checks that the storage holds all of it. */
    async putFile(key: string, file: string): Promise<{ size: number }> {
      const handle = await open(file, "r");
      try {
        const { size } = await handle.stat();
        // At most 10,000 parts.
        const part = Math.max(partBytes, Math.ceil(size / 10_000));
        const read = async (at: number) => {
          const buffer = Buffer.alloc(Math.min(part, size - at));
          for (let n = 0; n < buffer.length; ) {
            const { bytesRead } = await handle.read(buffer, n, buffer.length - n, at + n);
            if (!bytesRead) throw new Error("the file became shorter while it was being uploaded");
            n += bytesRead;
          }
          return buffer;
        };
        if (size <= part) await request("PUT", key, {}, await read(0));
        else {
          const [uploadId] = tags((await request("POST", key, { uploads: "" })).text, "UploadId");
          if (!uploadId) throw new S3Error("the storage did not start an upload in parts", 200);
          try {
            const parts: string[] = [];
            for (let at = 0, n = 1; at < size; at += part, n++) {
              const etag = (await request("PUT", key, { partNumber: String(n), uploadId }, await read(at))).headers.get("etag");
              if (!etag) throw new S3Error("the storage did not confirm a part", 200);
              parts.push(`<Part><PartNumber>${n}</PartNumber><ETag>${etag.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</ETag></Part>`);
            }
            await request("POST", key, { uploadId }, Buffer.from(`<CompleteMultipartUpload>${parts.join("")}</CompleteMultipartUpload>`));
          } catch (err) {
            // Parts left behind take space (and are paid for).
            await once("DELETE", key, { uploadId }).catch(() => {});
            throw err;
          }
        }
        const stored = Number((await request("HEAD", key)).headers.get("content-length"));
        if (stored !== size) throw new S3Error(`the storage holds ${stored} of ${size} bytes`, 200);
        return { size };
      } finally {
        await handle.close();
      }
    },
    /** Every key that starts with `prefix`. */
    async list(prefix: string): Promise<string[]> {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const { text } = await request("GET", "", { "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) });
        keys.push(...tags(text, "Key"));
        const next = tags(text, "IsTruncated")[0] === "true" ? tags(text, "NextContinuationToken")[0] : undefined;
        token = next === token ? undefined : next;
      } while (token);
      return keys;
    },
    async remove(key: string): Promise<void> {
      await request("DELETE", key);
    },
  };
}

/** These only answer at https://bucket.host; the others at https://host/bucket as well. */
const VIRTUAL_HOSTED = /(^|\.)(amazonaws\.com(\.cn)?|aliyuncs\.com|myqcloud\.com|volces\.com)$/;
const LOCAL = /^(localhost|[^.:]+|\[?::1\]?|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|.+\.(local|internal|lan))$/;

export type BackupStorage = S3Config & { prefix: string; keep: number };

/** Where database backups are copied to (BACKUP_S3_*); null: nowhere. */
export function backupStorage(env: Record<string, string | undefined> = process.env): BackupStorage | null {
  const get = (name: string) => env[`BACKUP_S3_${name}`]?.trim() || undefined;
  if (!["ENDPOINT", "BUCKET", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY"].some(get)) return null;
  const need = (name: string) => {
    const value = get(name);
    if (!value) throw new Error(`BACKUP_S3_${name} is not set`);
    return value;
  };
  let endpoint: URL;
  try {
    endpoint = new URL(need("ENDPOINT"));
  } catch (err) {
    throw err instanceof TypeError ? new Error("BACKUP_S3_ENDPOINT must be a URL such as https://s3.example.com") : err;
  }
  if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && LOCAL.test(endpoint.hostname))) throw new Error("BACKUP_S3_ENDPOINT must use https:// (http:// only for a storage on this machine or network)");
  if (endpoint.username || endpoint.password || endpoint.search) throw new Error("BACKUP_S3_ENDPOINT must be a plain address; the key goes to BACKUP_S3_ACCESS_KEY_ID and BACKUP_S3_SECRET_ACCESS_KEY");
  const style = get("PATH_STYLE");
  if (style && style !== "true" && style !== "false") throw new Error("BACKUP_S3_PATH_STYLE must be true or false");
  const keep = Number(get("KEEP") ?? 30);
  if (!Number.isInteger(keep) || keep < 0) throw new Error("BACKUP_S3_KEEP must be a whole number (0 keeps every backup)");
  const prefix = (get("PREFIX") ?? "zhilecto/").replace(/^\/+/, "");
  return {
    endpoint,
    bucket: need("BUCKET"),
    region: get("REGION") ?? (/(^|\.)s3[.-]([a-z0-9-]+)\.amazonaws\.com/.exec(endpoint.hostname)?.[2] || "us-east-1"),
    accessKeyId: need("ACCESS_KEY_ID"),
    secretAccessKey: need("SECRET_ACCESS_KEY"),
    sessionToken: get("SESSION_TOKEN"),
    pathStyle: style ? style === "true" : !VIRTUAL_HOSTED.test(endpoint.hostname),
    prefix: prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix,
    keep,
  };
}
