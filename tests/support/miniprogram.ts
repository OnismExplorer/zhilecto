import { createRequire } from "node:module";
import path from "node:path";

/**
 * A small stand-in for the WeChat mini program runtime: enough of `wx`, `Page` and `Component`
 * to load the native modules in miniprogram/ and drive their methods from tests.
 */
type Handler = (body: unknown, url: string) => { status?: number; data: unknown } | Promise<{ status?: number; data: unknown }>;

const root = path.resolve(import.meta.dirname, "../../miniprogram");
const load = createRequire(path.join(root, "app.js"));

export function miniProgram(routes: Record<string, Handler> = {}) {
  const storage = new Map<string, unknown>();
  const requests: { operation: string; body: unknown }[] = [];
  const calls: { api: string; options: Record<string, unknown> }[] = [];
  let definition: Record<string, unknown> | null = null;
  const stack: { route: string; options: Record<string, string> }[] = [];

  const record = (api: string) => (options: Record<string, unknown> = {}) => {
    calls.push({ api, options });
    (options.success as ((r: unknown) => void) | undefined)?.({ confirm: true });
    (options.complete as (() => void) | undefined)?.();
  };
  const wx = {
    getAccountInfoSync: () => ({ miniProgram: { envVersion: "develop" } }),
    getStorageSync: (key: string) => (storage.has(key) ? structuredClone(storage.get(key)) : ""),
    setStorageSync: (key: string, value: unknown) => void storage.set(key, structuredClone(value)),
    removeStorageSync: (key: string) => void storage.delete(key),
    request(options: { url: string; data: unknown; success: (r: unknown) => void; fail: () => void }) {
      const operation = options.url.replace(/^.*\/api\/miniprogram\//, "");
      const body = typeof options.data === "string" ? JSON.parse(options.data) : options.data;
      requests.push({ operation, body });
      const handler = routes[operation.split("?")[0]];
      Promise.resolve(handler ? handler(body, options.url) : { status: 404, data: { ok: false, message: "no route " + operation } })
        .then((r) => options.success({ statusCode: r.status ?? 200, data: r.data }), () => options.fail());
    },
    login: (options: { success: (r: unknown) => void }) => options.success({ code: "wx-code" }),
    showToast: record("showToast"),
    showModal: record("showModal"),
    reLaunch: record("reLaunch"),
    navigateTo: record("navigateTo"),
    navigateBack: record("navigateBack"),
    redirectTo: record("redirectTo"),
    pageScrollTo: record("pageScrollTo"),
    showShareMenu: record("showShareMenu"),
    vibrateShort: record("vibrateShort"),
  };
  const g = globalThis as Record<string, unknown>;
  g.wx = wx;
  g.getCurrentPages = () => stack;
  g.Page = (options: Record<string, unknown>) => { definition = options; };
  g.Component = (options: Record<string, unknown>) => { definition = options; };

  /** Loads a page or component module fresh and returns an instance with working setData. */
  function instance<T = Record<string, (...args: never[]) => unknown>>(file: string) {
    for (const key of Object.keys(load.cache)) if (key.startsWith(root)) delete load.cache[key];
    definition = null;
    load(path.join(root, file));
    const def = definition as Record<string, unknown> | null;
    if (!def) throw new Error("module did not register: " + file);
    const methods = (def.methods ?? {}) as Record<string, unknown>;
    const self: Record<string, unknown> = { ...def, ...methods, data: structuredClone(def.data ?? {}) };
    self.setData = (patch: Record<string, unknown>) => {
      const data = self.data as Record<string, unknown>;
      for (const [key, value] of Object.entries(patch)) {
        const parts = key.split(/\.|\[(\d+)\]/).filter(Boolean);
        let target = data;
        for (const part of parts.slice(0, -1)) target = target[part] as Record<string, unknown>;
        target[parts.at(-1)!] = value;
      }
    };
    self.triggerEvent = (name: string, detail: unknown) => calls.push({ api: "event:" + name, options: { detail } as Record<string, unknown> });
    for (const [key, value] of Object.entries(self)) if (typeof value === "function") self[key] = value.bind(self);
    return self as T & { data: Record<string, unknown> };
  }

  const ok = (data: unknown) => ({ data: { ok: true, data } });
  return { wx, storage, requests, calls, stack, instance, ok };
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
