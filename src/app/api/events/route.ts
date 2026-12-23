import { jsonError, routeUser } from "@/lib/http";
import { subscribeChanges } from "@/lib/realtime";

/**
 * Server-Sent Events: "change" whenever this account's data changes on any device. The page
 * then refreshes its server data. "site" when the site itself changed for everybody (维护模式): pages
 * that leave out the first, so as not to disturb an exam or a practice, still listen to it. A comment line every 25 s keeps proxies from closing it.
 */
export async function GET(request: Request) {
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "未登录。");
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (s: string) => {
        try {
          controller.enqueue(encoder.encode(s));
        } catch {
          cleanup();
        }
      };
      const event = (name: string) => () => send(`event: ${name}\ndata: ${Date.now()}\n\n`);
      const unsubscribe = await subscribeChanges(user.id, event("change"), event("site"));
      const heartbeat = setInterval(() => send(": keep-alive\n\n"), 25_000);
      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
      send("retry: 5000\n\n");
      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
