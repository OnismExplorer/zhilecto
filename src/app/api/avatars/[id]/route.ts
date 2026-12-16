import { z } from "zod";
import { jsonError, routeUser } from "@/lib/http";
import { readAvatar } from "@/features/account/avatar";

/** Profile pictures, for signed-in visitors only. Addresses carry a version, so they never change. */
export async function GET(_request: Request, { params }: RouteContext<"/api/avatars/[id]">) {
  const { id } = await params;
  if (!(await routeUser())) return jsonError(401, "UNAUTHENTICATED", "请先登录。");
  if (!z.uuid().safeParse(id).success) return jsonError(404, "NOT_FOUND", "头像不存在。");
  const file = await readAvatar(id);
  if (!file) return jsonError(404, "NOT_FOUND", "头像不存在。");
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(file.data.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
