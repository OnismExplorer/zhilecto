import { NextResponse } from "next/server";
import { z } from "zod";
import { decodeHtml } from "@/features/import-export/document/charset";
import { jsonError, PRIVATE_HEADERS, routeUser, sameOrigin } from "@/lib/http";
import { readBodyLimited } from "@/lib/request-body";
import { safeFetchBytes, SafeFetchError } from "@/lib/safe-fetch";

const MAX_BYTES = 5 * 1024 * 1024;
const PER_WINDOW = 30;
const WINDOW_MS = 10 * 60_000;
/** Pages fetched lately, by user: the site is not a crawler. */
const recent = new Map<string, number[]>();

function allow(userId: string): boolean {
  const now = Date.now();
  if (recent.size > 5000) for (const [id, times] of recent) if (times.at(-1)! < now - WINDOW_MS) recent.delete(id);
  const times = (recent.get(userId) ?? []).filter((t) => t > now - WINDOW_MS);
  if (times.length >= PER_WINDOW) return false;
  recent.set(userId, [...times, now]);
  return true;
}

/** Fetches a public web page for 导入 → 网页. It answers with the page's source as JSON; the browser takes the article out of it. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError(403, "FORBIDDEN", "请求来源无效。");
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const body: unknown = await readBodyLimited(request, 8192)
    .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)))
    .catch(() => null);
  const input = z.object({ url: z.string().trim().max(2000) }).safeParse(body);
  if (!input.success) return jsonError(400, "VALIDATION", "请输入网址。");
  if (!allow(user.id)) return jsonError(429, "LIMIT", "读取网页太频繁，请过几分钟再试。");
  try {
    const page = await safeFetchBytes(input.data.url.replace(/^http:/i, "https:"), {
      maxBytes: MAX_BYTES,
      timeoutMs: 15_000,
      accept: "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.5",
      agent: "Mozilla/5.0 (compatible; zhilecto-reader/1.0)",
    });
    const type = (page.contentType ?? "").toLowerCase();
    if (/^application\/pdf/.test(type)) return jsonError(422, "VALIDATION", "这个网址是 PDF 文件，请下载后用「选择文件」导入。");
    if (type && !/^(text\/|application\/xhtml)/.test(type)) return jsonError(422, "VALIDATION", "这个网址不是网页。");
    return NextResponse.json({ ok: true, data: { html: decodeHtml(page.bytes, type), url: page.finalUrl } }, { headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof SafeFetchError) return jsonError(422, "VALIDATION", `网页读取失败：${err.message}。可以在浏览器里打开它，复制内容后粘贴到这里。`);
    throw err;
  }
}
