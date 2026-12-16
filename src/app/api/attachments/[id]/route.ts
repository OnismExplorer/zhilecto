import { z } from "zod";
import { withUser } from "@/lib/db";
import { jsonError, routeUser } from "@/lib/http";
import { readAttachment } from "@/features/attachments/service";
import { readSharedAttachment } from "@/features/banks/service";

/**
 * Serves an attachment to its owner, or to a viewer of a shared bank whose content references
 * it (`?bank=<share token>`). Content is immutable per id, so it may be cached privately.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/attachments/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return jsonError(404, "NOT_FOUND", "附件不存在。");
  const shareToken = new URL(request.url).searchParams.get("bank");
  const user = await routeUser();
  let file = user ? await withUser(user.id, (tx) => readAttachment(tx, id)) : null;
  if (!file && shareToken) file = await readSharedAttachment(shareToken, id, user?.id ?? null);
  if (!file) return jsonError(user || shareToken ? 404 : 401, user || shareToken ? "NOT_FOUND" : "UNAUTHENTICATED", "附件不存在或无权访问。");
  const headers: Record<string, string> = {
    "Content-Type": file.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  };
  const size = file.data.byteLength;
  // Byte ranges: audio players (Safari in particular) seek and stream with Range requests.
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    return new Response(new Uint8Array(file.data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(file.data), { headers: { ...headers, "Content-Length": String(size) } });
}
