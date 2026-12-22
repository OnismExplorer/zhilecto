import { afterEach, describe, expect, it, vi } from "vitest";
import { subscribeDevice, type PushEnv } from "@/features/engagement/push-device";

const KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";
const never = <T,>() => new Promise<T>(() => {});
const sub = (endpoint = "https://push.example.com/abc") => ({ subscribe: vi.fn(async () => ({ endpoint }) as PushSubscription) });

function env(over: Partial<PushEnv> & { pushManager?: { subscribe: () => Promise<PushSubscription> }; active?: boolean; registered?: boolean } = {}): PushEnv {
  const pushManager = over.pushManager ?? sub();
  const registration = over.registered === false ? undefined : { active: over.active === false ? null : {}, pushManager };
  return {
    production: true,
    publicKey: KEY,
    notification: { permission: "default", requestPermission: vi.fn(async () => "granted" as const) },
    serviceWorker: { getRegistration: async () => registration, ready: never() },
    wait: { permission: 1000, worker: 100, subscribe: 100 },
    ...over,
  };
}

afterEach(() => vi.useRealTimers());

describe("turning on notifications for this device", () => {
  it("subscribes through the active worker and asks for permission before anything is awaited", async () => {
    const e = env();
    const pending = subscribeDevice(e);
    // Still inside the click: the prompt went out synchronously.
    expect(e.notification.requestPermission).toHaveBeenCalledTimes(1);
    await expect(pending).resolves.toEqual({ ok: true, endpoint: "https://push.example.com/abc" });
  });

  it("does not ask again once permission is granted", async () => {
    const e = env({ notification: { permission: "granted", requestPermission: vi.fn(async () => "granted" as const) } });
    await expect(subscribeDevice(e)).resolves.toMatchObject({ ok: true });
    expect(e.notification.requestPermission).not.toHaveBeenCalled();
  });

  it("explains that development builds have no service worker, without prompting", async () => {
    const e = env({ production: false });
    await expect(subscribeDevice(e)).resolves.toMatchObject({ ok: false, reason: "dev", title: "开发环境不能开启通知", hint: expect.stringContaining("npm run build") });
    expect(e.notification.requestPermission).not.toHaveBeenCalled();
  });

  it("stops before prompting when the server has no push key", async () => {
    const e = env({ publicKey: null });
    await expect(subscribeDevice(e)).resolves.toMatchObject({ ok: false, reason: "no-key" });
    expect(e.notification.requestPermission).not.toHaveBeenCalled();
  });

  it("tells a refusal apart from a closed prompt", async () => {
    await expect(subscribeDevice(env({ notification: { permission: "default", requestPermission: async () => "denied" } }))).resolves.toMatchObject({ reason: "denied", title: "浏览器没有允许通知" });
    await expect(subscribeDevice(env({ notification: { permission: "default", requestPermission: async () => "default" } }))).resolves.toMatchObject({ reason: "dismissed" });
    await expect(subscribeDevice(env({ notification: { permission: "default", requestPermission: () => Promise.reject(new Error("blocked")) } }))).resolves.toMatchObject({ reason: "dismissed" });
  });

  it("gives up on a prompt that never answers", async () => {
    vi.useFakeTimers();
    const pending = subscribeDevice(env({ notification: { permission: "default", requestPermission: never } }));
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toMatchObject({ reason: "dismissed", title: "浏览器没有回应通知权限请求" });
  });

  it("fails at once with no registered worker, where `ready` would never settle", async () => {
    const pushManager = sub();
    await expect(subscribeDevice(env({ registered: false, pushManager }))).resolves.toMatchObject({ ok: false, reason: "no-worker" });
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("waits briefly for a worker still installing, then gives up", async () => {
    vi.useFakeTimers();
    const pending = subscribeDevice(env({ active: false }));
    await vi.advanceTimersByTimeAsync(100);
    await expect(pending).resolves.toMatchObject({ reason: "no-worker" });

    const pushManager = sub("https://push.example.com/late");
    const late = subscribeDevice(env({ active: false, serviceWorker: { getRegistration: async () => ({ active: null, pushManager }), ready: Promise.resolve({ pushManager }) } }));
    await expect(late).resolves.toEqual({ ok: true, endpoint: "https://push.example.com/late" });
  });

  it("reports a push service that errors or hangs", async () => {
    const failing = { subscribe: async () => Promise.reject(new DOMException("Registration failed - push service error", "AbortError")) };
    await expect(subscribeDevice(env({ pushManager: failing }))).resolves.toMatchObject({ reason: "subscribe", hint: expect.stringContaining("push service error") });
    const refused = { subscribe: async () => Promise.reject(new DOMException("Permission denied", "NotAllowedError")) };
    await expect(subscribeDevice(env({ pushManager: refused }))).resolves.toMatchObject({ reason: "denied" });

    vi.useFakeTimers();
    const pending = subscribeDevice(env({ pushManager: { subscribe: never } }));
    await vi.advanceTimersByTimeAsync(100);
    await expect(pending).resolves.toMatchObject({ reason: "subscribe", title: "连接浏览器的推送服务超时" });
  });

  it("hands the push service the server key as bytes", async () => {
    const pushManager = sub();
    await subscribeDevice(env({ pushManager }));
    const [[options]] = pushManager.subscribe.mock.calls as unknown as [[PushSubscriptionOptionsInit]];
    expect(options.userVisibleOnly).toBe(true);
    expect(Buffer.from(options.applicationServerKey as Uint8Array).toString("base64url")).toBe(KEY);
  });
});
