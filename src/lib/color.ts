/** Colour conversions for the colour picker (pure). Channels: r, g, b 0–255; h 0–360, s and v 0–1. */
export type Rgb = { r: number; g: number; b: number };
export type Hsv = { h: number; s: number; v: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function hexToRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

export function rgbToHex({ r, g, b }: Rgb): `#${string}` {
  const x = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${x(r)}${x(g)}${x(b)}`;
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const d = max - Math.min(R, G, B);
  let h = 0;
  if (d) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const c = v * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const [r, g, b] = hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  const m = v - c;
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

export const hsvToHex = (c: Hsv) => rgbToHex(hsvToRgb(c));
export const hexToHsv = (hex: string): Hsv | null => {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHsv(rgb) : null;
};

/** WCAG relative luminance and contrast ratio (for the picker's legibility badge). */
export function luminance({ r, g, b }: Rgb) {
  const f = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: Rgb, b: Rgb) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** A pleasant random colour: hues walk the golden angle, saturation and brightness stay in a calm band. */
export function randomPleasant(seed = Math.random()): Hsv {
  return { h: (seed * 360 + 137.508 * Math.floor(seed * 97)) % 360, s: 0.5 + ((seed * 7.3) % 1) * 0.35, v: 0.55 + ((seed * 13.1) % 1) * 0.3 };
}

/** Colours that go with `c`: complementary, and the two analogous neighbours. */
export function harmonies(c: Hsv): { name: string; hsv: Hsv }[] {
  return [
    { name: "邻近色", hsv: { ...c, h: (c.h + 330) % 360 } },
    { name: "邻近色", hsv: { ...c, h: (c.h + 30) % 360 } },
    { name: "互补色", hsv: { ...c, h: (c.h + 180) % 360 } },
    { name: "三角色", hsv: { ...c, h: (c.h + 120) % 360 } },
  ];
}
