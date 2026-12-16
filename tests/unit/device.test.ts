import { describe, expect, it } from "vitest";
import { describeDevice } from "@/lib/auth/device";
import { formatAgo } from "@/lib/ago";

describe("describeDevice", () => {
  it("names browsers and systems", () => {
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")).toEqual({ label: "Chrome · Windows", kind: "desktop" });
    expect(describeDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")).toEqual({ label: "Safari · macOS", kind: "desktop" });
    expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toEqual({ label: "Safari · iPhone", kind: "phone" });
    expect(describeDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36")).toEqual({ label: "Chrome · Android", kind: "phone" });
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0")).toMatchObject({ label: "Edge · Windows" });
    expect(describeDevice("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1")).toMatchObject({ kind: "tablet" });
  });

  it("recognises WeChat and the mini program", () => {
    expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 MicroMessenger/8.0.50 miniProgram")).toEqual({ label: "微信小程序 · iPhone", kind: "miniprogram" });
    expect(describeDevice(null, "wx0123456789abcdef")).toEqual({ label: "微信小程序", kind: "miniprogram" });
    expect(describeDevice("Mozilla/5.0 (Linux; Android 14) Mobile MicroMessenger/8.0.50")).toMatchObject({ label: "微信 · Android" });
    expect(describeDevice(null)).toEqual({ label: "未知设备", kind: "unknown" });
  });
});

describe("formatAgo", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  it("says how long ago, then the date", () => {
    expect(formatAgo(new Date(now.getTime() - 20_000), now)).toBe("刚刚");
    expect(formatAgo(new Date(now.getTime() - 5 * 60_000), now)).toBe("5 分钟前");
    expect(formatAgo(new Date(now.getTime() - 3 * 3600_000), now)).toBe("3 小时前");
    expect(formatAgo(new Date(now.getTime() - 30 * 3600_000), now)).toBe("昨天");
    expect(formatAgo(new Date(now.getTime() - 4 * 86400_000), now)).toBe("4 天前");
    expect(formatAgo(null, now)).toBe("—");
    expect(formatAgo("2026-01-05T00:00:00Z", now)).toMatch(/^2026-01-0[45]$/);
  });
});
