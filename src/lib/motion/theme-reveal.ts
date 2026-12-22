import { prefersReducedMotion } from "./spring";
import { parseTheme, shownTheme, syncThemeColor } from "@/lib/theme";

type ViewTransitionDoc = Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };

/**
 * Switches the theme with a circle of the new theme spreading from where it was chosen (the
 * pointer, or the centre for keyboard use), using a view transition of the whole page. Browsers
 * without view transitions, and reduced motion, switch at once.
 *
 * The page changes as one layer (no part of it, e.g. a bar with its own transition name, switches
 * ahead of the rest), and the browser's own bars (theme-color) follow once the circle has covered
 * the screen, so nothing shows the new theme around content still in the old one.
 */
export function revealTheme(apply: () => void, origin: { x: number; y: number } | null) {
  const doc = document as ViewTransitionDoc;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    apply();
    return;
  }
  const x = origin?.x ?? innerWidth / 2;
  const y = origin?.y ?? innerHeight / 2;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  const before = shownTheme();
  root.classList.add("zl-theme-vt");
  const vt = doc.startViewTransition(() => {
    apply();
    syncThemeColor(before);
  });
  vt.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 520, easing: "cubic-bezier(0.32, 0.72, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {});
  vt.finished
    .finally(() => {
      root.classList.remove("zl-theme-vt");
      syncThemeColor(parseTheme(root.dataset.theme));
    })
    .catch(() => {});
}
