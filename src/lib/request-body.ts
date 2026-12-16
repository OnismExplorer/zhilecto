/** 在消费请求流时限制实际字节数，不能只信任可省略或伪造的 Content-Length。 */
export class BodyLimitError extends Error {
  constructor() { super("上传内容超过允许的大小。"); }
}

export async function* bodyChunksLimited(request: Pick<Request, "headers" | "body">, maxBytes: number): AsyncGenerator<Uint8Array> {
  const declared = Number(request.headers.get("content-length"));
  if (declared > maxBytes) {
    await request.body?.cancel();
    throw new BodyLimitError();
  }
  if (!request.body) return;
  const reader = request.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        throw new BodyLimitError();
      }
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readBodyLimited(request: Pick<Request, "headers" | "body">, maxBytes: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const bytes of bodyChunksLimited(request, maxBytes)) { chunks.push(bytes); size += bytes.byteLength; }
  return Buffer.concat(chunks, size);
}

/** multipart 解析也先走有界读取，避免解析器先完整吞入超大请求。 */
export async function readFormLimited(request: Request, maxBytes: number): Promise<FormData> {
  const bytes = await readBodyLimited(request, maxBytes);
  return new Response(bytes as BodyInit, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData();
}
