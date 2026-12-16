/**
 * The website running inside the WeChat mini program's web-view. The web-view cannot download
 * files, pick most files, or share to a chat, so those few steps open a native mini program page
 * through the WeChat JS-SDK (wx.miniProgram), which is loaded only inside the web-view.
 */
const SDK = "https://res.wx.qq.com/open/js/jweixin-1.6.0.js";

type Navigate = (options: { url: string; success?: () => void; fail?: (error: unknown) => void }) => void;
export type MiniProgramApi = { navigateTo: Navigate; redirectTo: Navigate };

declare global {
  interface Window {
    wx?: { miniProgram?: MiniProgramApi };
    __wxjs_environment?: string;
  }
}

/** The mini program's web-view sets "miniProgram" in the user agent (and the JS-SDK the environment flag). */
export const MINI_PROGRAM_AGENT = /miniProgram/i;

export function inMiniProgram() {
  return typeof window !== "undefined" && (MINI_PROGRAM_AGENT.test(navigator.userAgent) || window.__wxjs_environment === "miniprogram");
}

let sdk: Promise<MiniProgramApi> | null = null;

function loadSdk(): Promise<MiniProgramApi> {
  if (window.wx?.miniProgram) return Promise.resolve(window.wx.miniProgram);
  sdk ??= new Promise<MiniProgramApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK;
    script.async = true;
    const timer = setTimeout(() => fail(), 8000);
    function fail() {
      clearTimeout(timer);
      script.remove();
      sdk = null;
      reject(new Error("JS-SDK unavailable"));
    }
    script.onload = () => {
      clearTimeout(timer);
      if (window.wx?.miniProgram) resolve(window.wx.miniProgram);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return sdk;
}

/** A native page path such as "/pages/data/index" with its query (empty values are left out). */
export function nativeUrl(page: string, params: Record<string, string | null | undefined> = {}) {
  const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => !!entry[1])).toString();
  return query ? `${page}?${query}` : page;
}

/** Opens a native page above the web-view (`navigateTo`), or in its place (`redirectTo`). */
export async function openNative(url: string, how: "navigateTo" | "redirectTo" = "navigateTo") {
  const api = await loadSdk();
  await new Promise<void>((resolve, reject) => api[how]({ url, success: resolve, fail: reject }));
}
