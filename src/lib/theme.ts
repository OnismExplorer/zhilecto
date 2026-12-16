export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "zl_theme";

/** Light is the default reading theme (GOAL §11). */
export function parseTheme(value: string | undefined): Theme {
  return THEMES.includes(value as Theme) ? (value as Theme) : "light";
}

/** The browser chrome (status bar, title bar) takes the paper colour of the theme in use. */
const PAPER = { light: "#f6f5ef", dark: "#0e1311" } as const;

/** theme-color entries for a theme: one colour when chosen, both (by media) when following the system. */
export function themeColors(theme: Theme): { media?: string; color: string }[] {
  if (theme !== "system") return [{ color: PAPER[theme] }];
  return [
    { media: "(prefers-color-scheme: light)", color: PAPER.light },
    { media: "(prefers-color-scheme: dark)", color: PAPER.dark },
  ];
}

/**
 * Points the browser chrome at a theme after it changes on the client. The theme-color tags in the
 * head belong to React (Next renders them from the viewport): removing them would make React's
 * next update of the head fail (and the navigation with it). So they are only switched off, and
 * our own tags, marked, go first; only those are ever replaced.
 */
export function syncThemeColor(theme: Theme) {
  document.head.querySelectorAll("meta[data-zl-theme-color]").forEach((m) => m.remove());
  document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.media = "not all";
  });
  for (const { media, color } of themeColors(theme).reverse()) {
    const m = document.createElement("meta");
    m.name = "theme-color";
    m.content = color;
    m.dataset.zlThemeColor = "";
    if (media) m.media = media;
    document.head.prepend(m);
  }
}

/** Applies a theme on this device: the page, the cookie (so the server renders it next time), the browser chrome. */
export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; SameSite=Lax`;
  syncThemeColor(t);
  // Other controls showing the choice (the settings, the tool dock) follow it, after this call:
  // it often runs inside a view transition's update, where React must not render.
  setTimeout(() => window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: t })), 0);
}
export const THEME_EVENT = "zl:theme";

/** The theme actually showing (a "system" choice resolved by the device's setting). */
export function shownTheme(): "light" | "dark" {
  const t = parseTheme(document.documentElement.dataset.theme);
  if (t !== "system") return t;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
