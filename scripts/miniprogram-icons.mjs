/**
 * Draws the mini program's tab bar icons (WeChat accepts only PNG there) from the same lucide
 * icons as the website's phone tab bar, in the light and dark theme colours of
 * miniprogram/theme.json. Run after changing an icon or a colour:
 *   node scripts/miniprogram-icons.mjs
 */
import { mkdir } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookOpen, CircleUserRound, ClipboardCheck, Library, SunMedium } from "lucide-react";
import sharp from "sharp";

const OUT = new URL("../miniprogram/assets/tabs/", import.meta.url);
const TABS = { today: SunMedium, questions: Library, exams: ClipboardCheck, knowledge: BookOpen, me: CircleUserRound };
// Keep in step with tabBar colours in miniprogram/theme.json.
const COLORS = {
  light: { normal: "#626b60", selected: "#0d5240" },
  dark: { normal: "#8e9a93", selected: "#7fcca3" },
};
const SIZE = 81; // WeChat's recommended 81 × 81 px

await mkdir(OUT, { recursive: true });
for (const [name, Icon] of Object.entries(TABS)) {
  for (const [theme, colors] of Object.entries(COLORS)) {
    for (const [state, color] of Object.entries(colors)) {
      // The selected icon is drawn a little bolder, like the website's active tab.
      const svg = renderToStaticMarkup(createElement(Icon, { size: SIZE, color, strokeWidth: state === "selected" ? 2.25 : 1.75 }));
      const file = `${name}-${theme}${state === "selected" ? "-active" : ""}.png`;
      await sharp(Buffer.from(svg), { density: 288 }).resize(SIZE, SIZE).png({ compressionLevel: 9, palette: true }).toFile(new URL(file, OUT).pathname);
    }
  }
}
console.log("Tab icons written to miniprogram/assets/tabs/");
