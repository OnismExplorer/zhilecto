/*
 * 知拾 service worker: makes the app installable and keeps the offline practice page usable
 * without a connection. Only the offline shell and hashed static assets are cached; private
 * pages and API responses are never stored (they always go to the network).
 */
const STATIC = "zl-static-v1";
const SHELL = "/offline";
const PRECACHE = [SHELL, "/manifest.webmanifest", "/brand/app-icon-192.png", "/brand/app-icon-512.png", "/brand/zhilecto-mark.png"];

async function cacheShell() {
  const cache = await caches.open(STATIC);
  const res = await fetch(SHELL, { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put(SHELL, res);
  // The shell's scripts and styles, so it renders offline.
  const assets = [...new Set([...html.matchAll(/["'(](\/_next\/static\/[^"')\s]+)/g)].map((m) => m[1]))];
  await Promise.all(
    assets.map(async (url) => {
      if (await cache.match(url)) return;
      const r = await fetch(url);
      if (r.ok) await cache.put(url, r);
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC);
      await Promise.all(PRECACHE.slice(1).map((u) => cache.add(u).catch(() => {})));
      await cacheShell().catch(() => {});
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== STATIC) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  // Refresh the offline shell after a deploy or sign-in; it contains no user data.
  if (event.data?.type === "refresh-shell" || event.data?.type === "clear-private") event.waitUntil(cacheShell().catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          return await fetch(req);
        } catch {
          // Offline: every page falls back to the offline practice page.
          const shell = await caches.match(SHELL);
          return shell ?? new Response("离线：请连接网络后重试。", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
      })(),
    );
    return;
  }

  if (url.pathname.startsWith("/brand/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
  }
});

// Study reminders: pushes carry no data; ask the app what to show (with the user's session).
// With a due question it is 今天这一题: the question itself, answered from two buttons.
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let s = { title: "知拾", body: "花几分钟复习一下吧。", url: "/today" };
      try {
        const res = await fetch("/api/push/summary", { credentials: "same-origin", cache: "no-store" });
        if (res.ok) s = await res.json();
      } catch {
        /* offline: generic message */
      }
      await self.registration.showNotification(s.title, {
        body: s.body,
        icon: "/brand/app-icon-192.png",
        badge: "/brand/app-icon-192.png",
        tag: "zl-reminder",
        data: { url: s.url, question: s.question ?? null },
        actions: s.question
          ? [
              { action: "good", title: "想起来了" },
              { action: "again", title: "没想起来，看答案" },
            ]
          : [],
      });
    })(),
  );
});

async function openApp(path) {
  const url = new URL(path, self.location.origin).href;
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const open = wins.find((w) => w.url.startsWith(self.location.origin));
  if (open) {
    await open.focus();
    return open.navigate(url);
  }
  return self.clients.openWindow(url);
}

/** Records a rating chosen from 今天这一题's buttons; the answer, or null when it did not go through. */
async function answer(question, rating) {
  try {
    const res = await fetch("/api/push/answer", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId: question.id, rating, stateVersion: question.stateVersion, requestId: crypto.randomUUID() }),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url, question } = event.notification.data ?? {};
  event.waitUntil(
    (async () => {
      if (question && event.action === "good") {
        const res = await answer(question, "good");
        if (!res) return openApp(url ?? "/today");
        const days = Math.max(1, Math.round((new Date(res.nextDueAt).getTime() - Date.now()) / 86400000));
        return self.registration.showNotification("已记下：想起来了", {
          body: `下次在 ${days} 天后复习。今天的目标又近了一步。`,
          icon: "/brand/app-icon-192.png",
          badge: "/brand/app-icon-192.png",
          tag: "zl-reminder",
          silent: true,
        });
      }
      if (question && event.action === "again") {
        await answer(question, "again");
        return openApp(`/questions/${question.id}?reveal=1`);
      }
      return openApp(url ?? "/today");
    })(),
  );
});
