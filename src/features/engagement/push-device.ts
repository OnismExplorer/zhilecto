/**
 * Turning on notifications for this device, with every way it can stop spelled out: no service
 * worker in development builds, no push key, permission refused or never answered, a worker that
 * never becomes active, a push service that errors or hangs. Every wait is bounded, so the button
 * always comes back.
 */

export type PushFailure = {
  reason: "dev" | "no-key" | "denied" | "dismissed" | "no-worker" | "subscribe";
  title: string;
  hint: string;
};

export type PushResult = { ok: true; endpoint: string } | ({ ok: false } & PushFailure);

/** How long each step may take (ms). The permission prompt waits for a person, so it gets longest. */
export const PUSH_WAIT = { permission: 120_000, worker: 10_000, subscribe: 20_000 };

const TIMEOUT: unique symbol = Symbol("timeout");

function within<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof TIMEOUT>((resolve) => (timer = setTimeout(() => resolve(TIMEOUT), ms)));
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

const fail = (reason: PushFailure["reason"], title: string, hint: string): PushResult => ({ ok: false, reason, title, hint });

const urlB64ToUint8 = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

type Worker = { pushManager: Pick<PushManager, "subscribe"> };

export type PushEnv = {
  /** Development builds register no service worker (see components/shell/pwa.tsx). */
  production: boolean;
  publicKey: string | null;
  notification: { permission: NotificationPermission; requestPermission: () => Promise<NotificationPermission> };
  serviceWorker: { getRegistration: () => Promise<(Worker & { active: unknown }) | undefined>; ready: Promise<Worker> };
  wait?: Partial<typeof PUSH_WAIT>;
};

/**
 * Call straight from the click: the permission request goes out before anything is awaited, while
 * the click still counts as a user gesture (Safari and Firefox ignore a request made after an
 * await). Resolves with the subscription endpoint, or why there is none.
 */
export function subscribeDevice(env: PushEnv): Promise<PushResult> {
  if (!env.production) {
    return Promise.resolve(
      fail("dev", "开发环境不能开启通知", "开发服务器（npm run dev）不注册 Service Worker，浏览器推送只能在正式构建里开启：npm run build 后用 npm start 启动，并通过 HTTPS 或 localhost 打开。"),
    );
  }
  if (!env.publicKey) return Promise.resolve(fail("no-key", "服务器没有配置推送密钥", "需要管理员设置 PUSH_VAPID_PUBLIC_KEY / PUSH_VAPID_PRIVATE_KEY（npx tsx scripts/push-keys.ts 生成）后才能开启。"));
  const asked = env.notification.permission === "granted" ? Promise.resolve<NotificationPermission>("granted") : env.notification.requestPermission();
  return finish(asked, env.publicKey, env);
}

async function finish(asked: Promise<NotificationPermission>, publicKey: string, env: PushEnv): Promise<PushResult> {
  const wait = { ...PUSH_WAIT, ...env.wait };
  const permission = await within(asked, wait.permission).catch(() => "default" as const);
  if (permission === TIMEOUT) return fail("dismissed", "浏览器没有回应通知权限请求", "可以点地址栏左侧的网站设置允许通知，再点一次「在此设备接收通知」。");
  if (permission === "denied") return fail("denied", "浏览器没有允许通知", "可以在浏览器的网站设置中重新允许通知，然后刷新本页再开启。");
  if (permission !== "granted") return fail("dismissed", "还没有允许通知", "浏览器的询问被关掉了，再点一次就会重新询问。");

  // An installed worker that is not active yet gets a short wait; no worker at all fails at once
  // (`ready` would never settle).
  const registration = await env.serviceWorker.getRegistration().catch(() => undefined);
  const worker = !registration ? undefined : registration.active ? registration : await within(env.serviceWorker.ready, wait.worker).catch((): typeof TIMEOUT => TIMEOUT);
  if (!worker || worker === TIMEOUT) {
    return fail("no-worker", "应用的后台服务还没有就绪", "刷新页面后再试一次。无痕窗口或禁用了 Service Worker 的浏览器收不到通知。");
  }

  try {
    const sub = await within(worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(publicKey) }), wait.subscribe);
    if (sub === TIMEOUT) return fail("subscribe", "连接浏览器的推送服务超时", "检查网络后再试一次；有的浏览器在当前网络下连不上自己的推送服务。");
    return { ok: true, endpoint: sub.endpoint };
  } catch (e) {
    if (e instanceof DOMException && e.name === "NotAllowedError") return fail("denied", "浏览器没有允许通知", "可以在浏览器的网站设置中重新允许通知，然后刷新本页再开启。");
    return fail("subscribe", "浏览器的推送服务没有接受订阅", `稍后再试一次${e instanceof Error && e.message ? `（${e.message}）` : ""}。`);
  }
}
