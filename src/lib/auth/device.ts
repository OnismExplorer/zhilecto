/**
 * A person-readable name for the device behind a session ("Chrome · Windows", "微信小程序 ·
 * iPhone"), from its User-Agent. Only for showing devices and sign-ins; never for decisions.
 */
export type DeviceKind = "desktop" | "phone" | "tablet" | "miniprogram" | "unknown";

const OS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/HarmonyOS|OpenHarmony/i, "HarmonyOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];
const BROWSERS: [RegExp, string][] = [
  [/MicroMessenger/i, "微信"],
  [/EdgA?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Firefox\/|FxiOS/, "Firefox"],
  [/CriOS|Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

export function describeDevice(userAgent: string | null | undefined, wechatAppId?: string | null): { label: string; kind: DeviceKind } {
  const ua = userAgent ?? "";
  const os = OS.find(([re]) => re.test(ua))?.[1] ?? null;
  // The mini program's native side signs in with wx.request (no browser) and is tagged with its app.
  if (wechatAppId || /miniProgram/i.test(ua)) return { label: os ? `微信小程序 · ${os}` : "微信小程序", kind: "miniprogram" };
  if (!ua) return { label: "未知设备", kind: "unknown" };
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? null;
  const kind: DeviceKind = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "tablet" : /Mobile|iPhone|Android/.test(ua) ? "phone" : os ? "desktop" : "unknown";
  const label = [browser, os].filter(Boolean).join(" · ");
  return { label: label || "未知设备", kind };
}

/** How an account signed in (or tried to): shown to its owner and to administrators. */
export type LoginMethod = "password" | "github" | "wechat" | "register" | "invite" | "miniprogram";

export const LOGIN_METHOD_LABEL: Record<LoginMethod, string> = {
  password: "邮箱密码",
  github: "GitHub",
  wechat: "微信",
  register: "注册",
  invite: "邀请注册",
  miniprogram: "小程序密码",
};
