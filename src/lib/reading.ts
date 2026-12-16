/**
 * Reading settings (P1): a per-device preference kept in a cookie (like the theme), rendered
 * on the server as data attributes on <html> so there is no flash, and applied by CSS
 * variables to the Markdown reading surface.
 */
export const READING_COOKIE = "zl_reading";

export const READING_OPTIONS = {
  size: { s: "小", m: "标准", l: "大", xl: "特大" },
  leading: { compact: "紧凑", normal: "标准", relaxed: "宽松" },
  width: { narrow: "窄", normal: "标准", wide: "宽" },
  font: { sans: "无衬线", serif: "衬线（宋体）" },
  code: { scroll: "横向滚动", wrap: "自动换行" },
} as const;

export type Reading = { [K in keyof typeof READING_OPTIONS]: keyof (typeof READING_OPTIONS)[K] };
export const DEFAULT_READING: Reading = { size: "m", leading: "normal", width: "normal", font: "sans", code: "scroll" };

export function parseReading(raw: string | undefined): Reading {
  const out = { ...DEFAULT_READING };
  if (!raw) return out;
  for (const part of raw.split(".")) {
    const [k, v] = part.split("-") as [keyof Reading, string];
    if (k in READING_OPTIONS && v in READING_OPTIONS[k]) (out as Record<string, string>)[k] = v;
  }
  return out;
}

/** Compact cookie value: "size-l.leading-relaxed…". */
export function serializeReading(r: Reading) {
  return (Object.keys(READING_OPTIONS) as (keyof Reading)[]).map((k) => `${k}-${r[k]}`).join(".");
}

export function readingAttributes(r: Reading) {
  return {
    "data-reading-size": r.size,
    "data-reading-leading": r.leading,
    "data-reading-width": r.width,
    "data-reading-font": r.font,
    "data-reading-code": r.code,
  };
}

/** Applies reading settings on this device at once (the page's attributes) and keeps them (cookie). */
export function applyReading(r: Reading) {
  for (const [k, v] of Object.entries(readingAttributes(r))) document.documentElement.setAttribute(k, v);
  document.cookie = `${READING_COOKIE}=${serializeReading(r)}; path=/; max-age=31536000; SameSite=Lax`;
}

/** The reading settings this page shows (from its attributes). */
export function shownReading(): Reading {
  const el = document.documentElement;
  const out = { ...DEFAULT_READING };
  for (const k of Object.keys(READING_OPTIONS) as (keyof Reading)[]) {
    const v = el.getAttribute(`data-reading-${k}`);
    if (v && v in READING_OPTIONS[k]) (out as Record<string, string>)[k] = v;
  }
  return out;
}
