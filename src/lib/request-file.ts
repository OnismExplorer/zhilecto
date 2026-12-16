import "server-only";
import { createHash } from "node:crypto";
import { mkdtemp, open, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { bodyChunksLimited } from "./request-body";

/** 大备份流式落盘，主进程不分配整份上传内容；错误时也立即删除临时目录。 */
export async function readBodyFileLimited(request: Request, maxBytes: number) {
  const dir = await mkdtemp(path.join(tmpdir(), "zhilecto-upload-"));
  const file = path.join(dir, "body");
  const hash = createHash("sha256");
  const cleanup = () => rm(dir, { recursive: true, force: true });
  try {
    const handle = await open(file, "w");
    try {
      for await (const bytes of bodyChunksLimited(request, maxBytes)) {
        hash.update(bytes);
        await handle.writeFile(bytes);
      }
    } finally { await handle.close(); }
    return { file, digest: hash.digest("hex"), cleanup };
  } catch (error) { await cleanup(); throw error; }
}
