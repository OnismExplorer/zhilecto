import type { CSSProperties } from "react";
import { z } from "zod";

/**
 * Colours a topic or tag can carry (pure; shared by server and browser): one of the tuned palette
 * colours, or any custom "#rrggbb" picked with the colour picker. Null keeps the default look.
 */
export const LABEL_COLORS = ["slate", "red", "orange", "amber", "green", "teal", "blue", "indigo", "purple", "pink"] as const;
export type PaletteColor = (typeof LABEL_COLORS)[number];
export type HexColor = `#${string}`;
export type LabelColor = PaletteColor | HexColor;

const HEX = /^#[0-9a-f]{6}$/;
export const isHexColor = (v: unknown): v is HexColor => typeof v === "string" && HEX.test(v);
/** A palette name or a custom colour (any case in, lower case out). */
export const labelColorSchema = z.union([z.enum(LABEL_COLORS), z.string().trim().toLowerCase().regex(HEX, "颜色格式应为 #rrggbb")]).transform((v) => v as LabelColor);
export const isPaletteColor = (v: unknown): v is PaletteColor => typeof v === "string" && (LABEL_COLORS as readonly string[]).includes(v);

/**
 * Attributes that colour a label: palette colours come from tuned CSS tokens; a custom colour sets
 * --label-base and the stylesheet derives text and background from it at fixed lightness, so
 * the label stays legible in light and dark themes whatever was picked.
 */
export function labelAttrs(color: LabelColor | null | undefined): { "data-label"?: string; style?: CSSProperties } {
  if (!color) return {};
  if (isHexColor(color)) return { "data-label": "custom", style: { ["--label-base" as string]: color } };
  return { "data-label": color };
}

const PALETTE_THEMES: Record<PaletteColor, { light: [string, string]; dark: [string, string] }> = {
  slate: { light: ["#4a5560", "#eceef0"], dark: ["#c2cad1", "#262d33"] },
  red: { light: ["#a63d2a", "#f8e9e4"], dark: ["#f0927d", "#3a201b"] },
  orange: { light: ["#a2480f", "#fbeadc"], dark: ["#f2a774", "#3a2618"] },
  amber: { light: ["#85570a", "#f6eedb"], dark: ["#e3b866", "#33291a"] },
  green: { light: ["#2f6b1f", "#e8f2e2"], dark: ["#9fd486", "#1f2e19"] },
  teal: { light: ["#0a5e5a", "#def1ef"], dark: ["#7fd0c8", "#15302e"] },
  blue: { light: ["#1f5aa6", "#e3edf9"], dark: ["#8ab8f0", "#1a2a3d"] },
  indigo: { light: ["#3d3fa8", "#e8e8f8"], dark: ["#a9abf0", "#24253f"] },
  purple: { light: ["#7a3ea0", "#f1e6f7"], dark: ["#cfa2ec", "#2f2139"] },
  pink: { light: ["#a3346b", "#f8e4ee"], dark: ["#f09cc5", "#3a1d2b"] },
};

/**
 * A label's text and background in a given theme, as CSS colours (the same values the stylesheet
 * uses), for previews that show both themes side by side.
 */
export function labelColorsIn(color: LabelColor, theme: "light" | "dark"): { fg: string; bg: string } {
  if (isHexColor(color)) {
    return theme === "light"
      ? { fg: `oklch(from ${color} 0.46 min(c, 0.17) h)`, bg: `oklch(from ${color} 0.95 min(c, 0.045) h)` }
      : { fg: `oklch(from ${color} 0.84 min(c, 0.13) h)`, bg: `oklch(from ${color} 0.29 min(c, 0.06) h)` };
  }
  const [fg, bg] = PALETTE_THEMES[color][theme];
  return { fg, bg };
}

/** Representative swatch colours of the palette (the light theme's text colour), for the picker. */
export const PALETTE_HEX: Record<PaletteColor, HexColor> = {
  slate: "#4a5560",
  red: "#a63d2a",
  orange: "#a2480f",
  amber: "#85570a",
  green: "#2f6b1f",
  teal: "#0a5e5a",
  blue: "#1f5aa6",
  indigo: "#3d3fa8",
  purple: "#7a3ea0",
  pink: "#a3346b",
};

export const LABEL_COLOR_NAME: Record<PaletteColor, string> = {
  slate: "石板灰",
  red: "朱红",
  orange: "橙",
  amber: "琥珀",
  green: "草绿",
  teal: "青",
  blue: "蓝",
  indigo: "靛蓝",
  purple: "紫",
  pink: "粉",
};

export const TAXONOMY_DESCRIPTION_MAX = 2000;

export const isLabelColor = (v: unknown): v is LabelColor => isPaletteColor(v) || isHexColor(v);

export const TAXONOMY_KIND_LABEL = { topic: "专题", tag: "标签" } as const;

/** Levels of nesting a topic tree allows (前端 → React → Hooks → …). */
export const TOPIC_DEPTH_MAX = 4;

type TreeItem = { id: string; parentId: string | null; name: string };
export type TreeEntry<T> = T & { depth: number; path: string[] };

/**
 * Topics in tree order: each parent before its children, siblings in the list's order. A parent
 * missing from the list (or a cycle) makes the topic a root, so every topic appears exactly once.
 */
export function topicTree<T extends TreeItem>(list: readonly T[]): TreeEntry<T>[] {
  const ids = new Set(list.map((t) => t.id));
  const children = new Map<string | null, T[]>();
  for (const t of list) {
    const parent = t.parentId && ids.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), t]);
  }
  const out: TreeEntry<T>[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number, path: string[]) => {
    for (const t of children.get(parent) ?? []) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push({ ...t, depth, path: [...path, t.name] });
      walk(t.id, depth + 1, [...path, t.name]);
    }
  };
  walk(null, 0, []);
  // Members of a cycle never reach a root: list them as roots.
  for (const t of list) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push({ ...t, depth: 0, path: [t.name] });
    walk(t.id, 1, [t.name]);
  }
  return out;
}

/** A topic and all of its subtopics. */
export function topicSubtreeIds(list: readonly TreeItem[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const t of list) if (t.parentId === out[i] && !out.includes(t.id)) out.push(t.id);
  return out;
}

/** "前端 › React": a topic's place in the tree, for menus and labels. */
export const topicPathLabel = (path: readonly string[]) => path.join(" › ");

/** Topics in tree order, each named by its path ("前端 › React"): for menus and chips outside the tree view. */
export function nestedTopics<T extends TreeItem>(list: readonly T[]): (TreeEntry<T> & { label: string })[] {
  return topicTree(list).map((t) => ({ ...t, label: topicPathLabel(t.path) }));
}
