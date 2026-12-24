import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { outdated } from "../../scripts/db-backup";
import { backupStorage, objectUrl, s3Client, signRequest, type S3Config } from "@/lib/s3";

const keys = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };

describe("signing requests to S3", () => {
  // Signatures made with botocore 1.45.8 (S3SigV4Auth) for the same requests at the same time.
  it.each([
    ["PUT", "https://s3.eu-central-1.amazonaws.com/my-bucket/zhilecto/zhilecto-sqlite-20261224-031500-000.db.gz", "eu-central-1", "backup bytes", undefined, "fe496d0ee468bf357f2727dcd4cc74d1606056eec9eff53d03932d3cc5dd44f9"],
    ["GET", "https://my-bucket.oss-cn-hangzhou.aliyuncs.com/?list-type=2&prefix=zhilecto%2Fzhilecto-", "oss-cn-hangzhou", "", undefined, "fc3636b53fc21be29ec94d126492f04d1fcf8985f5db6e1569be6db20d945d3f"],
    ["PUT", "http://127.0.0.1:9000/b/a%20b/%E5%A4%87%E4%BB%BD%281%29%2B%27%21%2A.dump?partNumber=2&uploadId=x%2By%3D%3D", "us-east-1", "\0\x01", undefined, "a3923d8b21688d3566a52cf9310afdd7ca46e1df0ee74e3954787d1676f897b7"],
    ["DELETE", "https://acc.r2.cloudflarestorage.com/b/k", "auto", "", "session/token+1==", "3ffaa7019d1f692ace2515b271a0bcc07389e20d320767787c67daf6c31af2d5"],
  ])("%s %s", (method, url, region, body, sessionToken, signature) => {
    const headers = signRequest({ ...keys, region, sessionToken }, {
      method, url: new URL(url), at: new Date("2026-12-24T03:15:00Z"), headers: body ? { "Content-Type": "application/octet-stream" } : {},
      payloadHash: createHash("sha256").update(body, "latin1").digest("hex"),
    });
    expect(headers["x-amz-date"]).toBe("20261224T031500Z");
    expect(headers.authorization).toMatch(new RegExp(`^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261224/${region}/s3/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=${signature}$`));
  });

  it("writes addresses the way they are signed", () => {
    const at = (endpoint: string, pathStyle: boolean, key?: string, query?: Record<string, string>) => objectUrl({ endpoint: new URL(endpoint), bucket: "b", pathStyle }, key, query).href;
    expect(at("http://127.0.0.1:9000", true, "a b/备份(1)+'!*.dump", { uploadId: "x+y==", partNumber: "2" })).toBe("http://127.0.0.1:9000/b/a%20b/%E5%A4%87%E4%BB%BD%281%29%2B%27%21%2A.dump?partNumber=2&uploadId=x%2By%3D%3D");
    expect(at("https://s3.example.com/base/", true)).toBe("https://s3.example.com/base/b/");
    expect(at("https://oss-cn-hangzhou.aliyuncs.com", false, "k")).toBe("https://b.oss-cn-hangzhou.aliyuncs.com/k");
  });
});

describe("where backups are copied to", () => {
  const set = { BACKUP_S3_ENDPOINT: "https://s3.eu-central-1.amazonaws.com", BACKUP_S3_BUCKET: "b", BACKUP_S3_ACCESS_KEY_ID: "id", BACKUP_S3_SECRET_ACCESS_KEY: "secret" };
  it("is nowhere until it is set, and all of it has to be", () => {
    expect(backupStorage({})).toBeNull();
    expect(backupStorage({ BACKUP_S3_PREFIX: "x", BACKUP_S3_ENDPOINT: " " })).toBeNull();
    expect(() => backupStorage({ BACKUP_S3_BUCKET: "b" })).toThrow("BACKUP_S3_ENDPOINT is not set");
    expect(() => backupStorage({ ...set, BACKUP_S3_SECRET_ACCESS_KEY: "" })).toThrow("BACKUP_S3_SECRET_ACCESS_KEY is not set");
  });
  it("knows how each service wants to be addressed", () => {
    expect(backupStorage(set)).toMatchObject({ region: "eu-central-1", pathStyle: false, prefix: "zhilecto/", keep: 30 });
    expect(backupStorage({ ...set, BACKUP_S3_ENDPOINT: "https://acc.r2.cloudflarestorage.com", BACKUP_S3_REGION: "auto", BACKUP_S3_PREFIX: "/site-a", BACKUP_S3_KEEP: "0" })).toMatchObject({ region: "auto", pathStyle: true, prefix: "site-a/", keep: 0 });
    expect(backupStorage({ ...set, BACKUP_S3_ENDPOINT: "https://oss-cn-hangzhou.aliyuncs.com" })?.pathStyle).toBe(false);
    expect(backupStorage({ ...set, BACKUP_S3_ENDPOINT: "http://minio:9000" })).toMatchObject({ region: "us-east-1", pathStyle: true });
    expect(backupStorage({ ...set, BACKUP_S3_PATH_STYLE: "true" })?.pathStyle).toBe(true);
  });
  it("refuses an address that would send the backup in the clear, and nonsense", () => {
    for (const [name, value] of [["ENDPOINT", "http://s3.example.com"], ["ENDPOINT", "s3.example.com"], ["ENDPOINT", "https://id:key@s3.example.com"], ["KEEP", "-1"], ["KEEP", "many"], ["PATH_STYLE", "yes"]]) {
      expect(() => backupStorage({ ...set, [`BACKUP_S3_${name}`]: value }), `${name}=${value}`).toThrow(/^BACKUP_S3_/);
    }
  });
});

describe("the oldest backups", () => {
  it("goes by the time in the name, whichever database wrote it, and leaves other files alone", () => {
    const names = ["zhilecto-sqlite-20260101-000000-000.db.gz", "zhilecto-sqlite-20260102-000000-000.db.gz", "zhilecto-postgres-20260103-000000-000.dump", "zhilecto-mysql-20260104-000000-000.sql.gz", "notes.txt", "zhilecto-sqlite-20260101-000000-000.db.gz.partial"];
    // A site that moved from SQLite to PostgreSQL keeps its new backups.
    expect(outdated(names, 2)).toEqual([names[1], names[0]]);
    expect(outdated(names, 9)).toEqual([]);
  });
});

describe("talking to the storage", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "zl-s3-"));
  let server: Server | null = null;
  afterEach(() => void (server?.closeAllConnections(), server?.close(), (server = null)));
  const seen: string[] = [];
  /** A storage that answers what `reply` says; without an answer, 200. */
  async function storage(reply: (req: IncomingMessage, body: Buffer, n: number) => { status?: number; headers?: Record<string, string>; body?: string } | void, options = {}) {
    seen.length = 0;
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = Buffer.concat(chunks);
      expect(req.headers["x-amz-content-sha256"]).toBe(createHash("sha256").update(body).digest("hex"));
      seen.push(`${req.method} ${req.url}`);
      const r = reply(req, body, seen.length) ?? {};
      res.writeHead(r.status ?? 200, r.headers).end(r.body);
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const c: S3Config = { ...keys, endpoint: new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`), bucket: "b", region: "us-east-1", pathStyle: true };
    return s3Client(c, { retryMs: [1, 1], ...options });
  }
  const file = (size: number) => {
    const f = path.join(dir, `f${size}`);
    writeFileSync(f, Buffer.alloc(size, 7));
    return f;
  };

  it("tries again after a passing failure, and gives up on a refusal with its reason", async () => {
    const s3 = await storage((req, _body, n) => (n < 3 ? { status: 503 } : req.method === "HEAD" ? { headers: { "content-length": "5" } } : undefined));
    expect(await s3.putFile("k", file(5))).toEqual({ size: 5 });
    expect(seen).toEqual(["PUT /b/k", "PUT /b/k", "PUT /b/k", "HEAD /b/k"]);
    server!.close();
    const refused = await storage(() => ({ status: 403, body: "<Error><Code>SignatureDoesNotMatch</Code><Message>The key &amp; signature differ</Message></Error>" }));
    await expect(refused.putFile("k", file(5))).rejects.toThrow(/HTTP 403 SignatureDoesNotMatch The key & signature differ$/);
    expect(seen).toHaveLength(1);
  });

  it("notices when the storage does not hold all of it", async () => {
    const s3 = await storage((req) => (req.method === "HEAD" ? { headers: { "content-length": "4" } } : undefined));
    await expect(s3.putFile("k", file(5))).rejects.toThrow("the storage holds 4 of 5 bytes");
  });

  it("sends a large file in parts, and leaves none behind when that fails", async () => {
    const parts: number[] = [];
    let complete = "";
    const s3 = await storage((req, body) => {
      if (req.url!.endsWith("?uploads=")) return { body: "<R><UploadId>a+b</UploadId></R>" };
      if (req.method === "PUT") return parts.push(body.length), { headers: { etag: `"${parts.length}"` } as Record<string, string> };
      if (req.method === "POST") return void (complete = body.toString());
      return { headers: { "content-length": "25" } };
    }, { partBytes: 10 });
    await s3.putFile("k", file(25));
    expect(parts).toEqual([10, 10, 5]);
    expect(seen[1]).toBe("PUT /b/k?partNumber=1&uploadId=a%2Bb");
    expect(complete).toBe('<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>"1"</ETag></Part><Part><PartNumber>2</PartNumber><ETag>"2"</ETag></Part><Part><PartNumber>3</PartNumber><ETag>"3"</ETag></Part></CompleteMultipartUpload>');
    server!.close();
    // The storage says 200, and in the body that it did not work.
    const failing = await storage((req) => (req.url!.endsWith("?uploads=") ? { body: "<UploadId>u</UploadId>" } : req.method === "PUT" ? { headers: { etag: "e" } } : req.method === "POST" ? { body: "<Error><Code>InternalError</Code></Error>" } : undefined), { partBytes: 10 });
    await expect(failing.putFile("k", file(25))).rejects.toThrow("InternalError");
    expect(seen.at(-1)).toBe("DELETE /b/k?uploadId=u");
  });

  it("lists page by page", async () => {
    const s3 = await storage((_req, _body, n) => ({ body: n === 1 ? "<L><IsTruncated>true</IsTruncated><Contents><Key>p/a&amp;b</Key></Contents><NextContinuationToken>t/1=</NextContinuationToken></L>" : "<L><IsTruncated>false</IsTruncated><Contents><Key>p/c</Key></Contents></L>" }));
    expect(await s3.list("p/")).toEqual(["p/a&b", "p/c"]);
    expect(seen).toEqual(["GET /b/?list-type=2&prefix=p%2F", "GET /b/?continuation-token=t%2F1%3D&list-type=2&prefix=p%2F"]);
    rmSync(dir, { recursive: true, force: true });
  });
});
