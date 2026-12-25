/** A page's bytes as text, in the encoding its header or its own first lines name (many Chinese pages are GBK). */
export function decodeHtml(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const named = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? "utf-8";
  for (const encoding of [named, "utf-8"]) {
    try {
      return new TextDecoder(/^gb/i.test(encoding) ? "gb18030" : encoding).decode(bytes);
    } catch {
      // An unknown name: UTF-8.
    }
  }
  return "";
}
