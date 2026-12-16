/**
 * QR codes for links (invites, share cards, authenticator setup), drawn the same way on a canvas
 * (images people save) and as SVG (pages): rounded finder eyes, square modules, and optionally the
 * brand mark on a white tile in the middle. The mark covers far less than the 30% of the code that
 * error correction level H can restore, and the modules under it are left out so it reads cleanly.
 */
import QRCode from "qrcode";

export type QrMatrix = { size: number; dark: (x: number, y: number) => boolean };

/** The modules of `text` (level H, the smallest version that fits). */
export function qrMatrix(text: string): QrMatrix {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "H" });
  return { size: modules.size, dark: (x, y) => Boolean(modules.get(y, x)) };
}

/** The share of the code's width the middle mark takes (with its tile). */
export const LOGO_SHARE = 0.24;
const QUIET = 2;

type Geometry = { cells: number; logoFrom: number; logoTo: number };

function geometry(m: QrMatrix, logo: boolean): Geometry {
  const cells = m.size + QUIET * 2;
  if (!logo) return { cells, logoFrom: -1, logoTo: -1 };
  // A whole number of modules, odd so it centres on the middle module.
  let span = Math.round(m.size * LOGO_SHARE);
  if (span % 2 === 0) span += 1;
  const from = (m.size - span) / 2;
  return { cells, logoFrom: from, logoTo: from + span };
}

const inEye = (m: QrMatrix, x: number, y: number) => (x < 7 && y < 7) || (x >= m.size - 7 && y < 7) || (x < 7 && y >= m.size - 7);
const underLogo = (g: Geometry, x: number, y: number) => x >= g.logoFrom && x < g.logoTo && y >= g.logoFrom && y < g.logoTo;
const eyes = (m: QrMatrix) => [
  [0, 0],
  [m.size - 7, 0],
  [0, m.size - 7],
];

export type QrStyle = { fg?: string; bg?: string; logo?: CanvasImageSource | null; logoAspect?: number };

/** Draws the code in the square at (x, y) of side `size`, its white quiet zone included. */
export function drawQr(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, { fg = "#15201b", bg = "#ffffff", logo = null, logoAspect = 512 / 395 }: QrStyle = {}) {
  const m = qrMatrix(text);
  const g = geometry(m, Boolean(logo));
  const u = size / g.cells;
  const o = QUIET * u;
  ctx.save();
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, u * 1.5);
  ctx.fill();
  ctx.fillStyle = fg;
  for (let my = 0; my < m.size; my++) {
    for (let mx = 0; mx < m.size; mx++) {
      if (!m.dark(mx, my) || inEye(m, mx, my) || underLogo(g, mx, my)) continue;
      // A hair of overlap so neighbouring modules do not show seams when scaled.
      ctx.fillRect(x + o + mx * u, y + o + my * u, u + 0.5, u + 0.5);
    }
  }
  for (const [ex, ey] of eyes(m)) {
    const ox = x + o + ex * u;
    const oy = y + o + ey * u;
    ctx.beginPath();
    ctx.roundRect(ox, oy, 7 * u, 7 * u, 2 * u);
    ctx.roundRect(ox + u, oy + u, 5 * u, 5 * u, 1.3 * u);
    ctx.fill("evenodd");
    ctx.beginPath();
    ctx.roundRect(ox + 2 * u, oy + 2 * u, 3 * u, 3 * u, 0.9 * u);
    ctx.fill();
  }
  if (logo) {
    const lx = x + o + g.logoFrom * u;
    const ly = y + o + g.logoFrom * u;
    const span = (g.logoTo - g.logoFrom) * u;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(lx, ly, span, span, span * 0.22);
    ctx.fill();
    const pad = span * 0.16;
    const w = span - pad * 2;
    const h = w / logoAspect;
    ctx.drawImage(logo, lx + pad, ly + (span - h) / 2, w, h);
  }
  ctx.restore();
}

/** The code as SVG markup parts (paths in module units, the view box and where a logo goes). */
export function qrSvg(text: string, logo: boolean) {
  const m = qrMatrix(text);
  const g = geometry(m, logo);
  let d = "";
  for (let my = 0; my < m.size; my++) {
    for (let mx = 0; mx < m.size; mx++) {
      if (!m.dark(mx, my) || inEye(m, mx, my) || underLogo(g, mx, my)) continue;
      d += `M${mx + QUIET} ${my + QUIET}h1v1h-1z`;
    }
  }
  return {
    cells: g.cells,
    modules: d,
    eyes: eyes(m).map(([ex, ey]) => ({ x: ex + QUIET, y: ey + QUIET })),
    logo: logo ? { at: g.logoFrom + QUIET, span: g.logoTo - g.logoFrom } : null,
  };
}
