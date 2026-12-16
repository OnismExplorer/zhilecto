import "server-only";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";
import path from "node:path";

// Turbopack 的 import.meta.url 指向源码虚拟路径；从实际应用目录解析外部包。
const archiveRequire = createRequire(path.join(process.cwd(), "package.json"));

/** 整个 ZIP 解析在单个 Worker 中执行，避免库按压缩比退回主线程同步解压。 */
export function unpackArchive(source: Uint8Array | { file: string }, policy: {
  maxBytes: number; maxEntries: number; maxEntryBytes: number; pattern: string; jsonMaxBytes?: number;
}): Promise<Record<string, Uint8Array>> {
  // transferList 转移所有权，避免输入再复制到 Worker；调用方之后不能使用 bytes。
  const input = source instanceof Uint8Array
    ? (source.byteOffset === 0 && source.byteLength === source.buffer.byteLength ? source : Uint8Array.from(source))
    : undefined;
  return new Promise((resolve, reject) => {
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads');
      const { unzipSync } = require(workerData.modulePath);
      try {
        const p = workerData.policy;
        const pattern = new RegExp(p.pattern, 'i');
        let total = 0, count = 0;
        const seen = new Set();
        const input = workerData.bytes || require('node:fs').readFileSync(workerData.file);
        const files = unzipSync(input, { filter(file) {
          if (!pattern.test(file.name)) return false;
          const max = file.name === 'backup.json' ? (p.jsonMaxBytes || p.maxEntryBytes) : p.maxEntryBytes;
          if (seen.has(file.name)) throw new Error('压缩包包含重名条目。');
          seen.add(file.name);
          total += file.originalSize;
          if (++count > p.maxEntries || total > p.maxBytes || file.originalSize > max) throw new Error('压缩包解压后超过允许的大小或条目数量。');
          return true;
        }});
        parentPort.postMessage({ files }, Object.values(files).map(bytes => bytes.buffer));
      } catch (error) { parentPort.postMessage({ error: error.message }); }
    `, {
      eval: true,
      workerData: { bytes: input, file: "file" in source ? source.file : undefined, policy, modulePath: archiveRequire.resolve(/* turbopackIgnore: true */ "fflate") },
      transferList: input ? [input.buffer as ArrayBuffer] : [],
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    const timeout = setTimeout(() => { void worker.terminate(); reject(new Error("解压超时，请拆分后重试。")); }, 120_000);
    worker.once("message", (result: { files?: Record<string, Uint8Array>; error?: string }) => {
      clearTimeout(timeout);
      void worker.terminate();
      if (result.error) reject(new Error(result.error));
      else resolve(result.files!);
    });
    worker.once("error", (error) => { clearTimeout(timeout); reject(error); });
    worker.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`解压进程退出（${code}），请拆分后重试。`));
    });
  });
}
