import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { LOGO_SHARE, qrMatrix, qrSvg } from "@/lib/qr";

/**
 * Renders the code as the SVG and canvas renderers do — the modules under the middle mark left
 * white — into pixels, and reads it back with a real decoder.
 */
function render(text: string, logo: boolean, scale = 6) {
  const m = qrMatrix(text);
  const svg = qrSvg(text, logo);
  const quiet = (svg.cells - m.size) / 2;
  const side = svg.cells * scale;
  const px = new Uint8ClampedArray(side * side * 4).fill(255);
  const under = (x: number, y: number) => !!svg.logo && x + quiet >= svg.logo.at && x + quiet < svg.logo.at + svg.logo.span && y + quiet >= svg.logo.at && y + quiet < svg.logo.at + svg.logo.span;
  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      if (!m.dark(x, y) || under(x, y)) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = (((y + quiet) * scale + dy) * side + (x + quiet) * scale + dx) * 4;
          px[i] = px[i + 1] = px[i + 2] = 0;
        }
      }
    }
  }
  return { data: jsQR(px, side, side)?.data ?? null, matrix: m, svg };
}

const INVITE = "https://zhilecto.example.com/register?invite=AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const OTPAUTH = "otpauth://totp/%E7%9F%A5%E6%8B%BE%3Ame%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=%E7%9F%A5%E6%8B%BE&algorithm=SHA1&digits=6&period=30";

describe("QR codes", () => {
  it("scan back to the link, with the brand mark in the middle and without", () => {
    for (const text of [INVITE, OTPAUTH, "https://x.example/c/abc"]) {
      expect(render(text, true).data).toBe(text);
      expect(render(text, false).data).toBe(text);
    }
  });

  it("leave the mark well inside what error correction H restores", () => {
    const { matrix, svg } = render(INVITE, true);
    const covered = (svg.logo!.span * svg.logo!.span) / (matrix.size * matrix.size);
    expect(covered).toBeLessThan(0.1);
    expect(svg.logo!.span).toBeGreaterThanOrEqual(Math.floor(matrix.size * LOGO_SHARE));
    // Centred on the middle module.
    expect(svg.logo!.at * 2 + svg.logo!.span).toBe(svg.cells);
  });

  it("use the smallest version that fits, with the three finder eyes in the corners", () => {
    const small = qrMatrix("hi");
    expect(small.size).toBe(21);
    const m = qrMatrix(INVITE);
    expect((m.size - 17) % 4).toBe(0);
    for (const [ox, oy] of [[0, 0], [m.size - 7, 0], [0, m.size - 7]]) {
      expect(m.dark(ox, oy) && m.dark(ox + 6, oy + 6) && m.dark(ox + 3, oy + 3) && !m.dark(ox + 1, oy + 1)).toBe(true);
    }
  });
});
