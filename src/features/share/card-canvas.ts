/**
 * Draws a share card on a canvas, in the light 晴岚 palette whatever the theme (a shared image
 * should look the same everywhere): paper with watercolour light, the brand, the result as a big
 * figure with its details, and a footer inviting the reader with the link. Drawn in the browser
 * so Chinese text uses the device's own fonts.
 */
import type { ExamCard, GardenCard, PracticeCard, RecapCard, ShareCardData } from "./types";
import { periodName } from "./recap-text";
import { drawQr } from "@/lib/qr";

export const CARD_W = 1080;
export const CARD_H = 1440;

type Palette = { paper: string; paper2: string; surface: string; ink: string; ink2: string; ink3: string; line: string; pine: string; pineSoft: string; jade: string; sun: string; sky: string; grain: string };

/** The card's palettes: morning (default) and the themes from the 积分商城 (dusk, night). */
const THEMES: Record<string, Palette> = {
  "": {
    paper: "#f6f5ef",
    paper2: "#edebe3",
    surface: "#ffffff",
    ink: "#15201b",
    ink2: "#46514b",
    ink3: "#5f6862",
    line: "#e8e6dd",
    pine: "#0d5240",
    pineSoft: "#e6f1e9",
    jade: "#6fb592",
    sun: "#d4a03c",
    sky: "#7cb4c4",
    grain: "rgba(21, 32, 27, 0.035)",
  },
  // Late afternoon: warm paper, a low gold sun and a blush of evening cloud.
  dusk: {
    paper: "#f8efe3",
    paper2: "#efe1cd",
    surface: "#fffaf3",
    ink: "#2a1d14",
    ink2: "#5a4636",
    ink3: "#7a6656",
    line: "#ead9c3",
    pine: "#9a4a1e",
    pineSoft: "#f6e3d0",
    jade: "#d98a4e",
    sun: "#e2a33b",
    sky: "#c97a8a",
    grain: "rgba(60, 30, 10, 0.04)",
  },
  // Night in the pines: deep green-black, moonlight and soft jade.
  night: {
    paper: "#0f1513",
    paper2: "#1d2622",
    surface: "#18201c",
    ink: "#eaf0ec",
    ink2: "#bfcbc4",
    ink3: "#8d9a93",
    line: "#2c3631",
    pine: "#9fdcbb",
    pineSoft: "#1f3329",
    jade: "#5fae88",
    sun: "#e8d29a",
    sky: "#7aa7c4",
    grain: "rgba(255, 255, 255, 0.03)",
  },
};

/** The palette of the card being drawn (set by drawCard). */
let C: Palette = THEMES[""];

type Fonts = { sans: string; display: string };

/** The page's own font stacks (Geist + the system's Chinese fonts; Fraunces for figures). */
export async function cardFonts(): Promise<Fonts> {
  const body = getComputedStyle(document.body);
  const sans = body.fontFamily || "sans-serif";
  const fraunces = body.getPropertyValue("--font-fraunces").trim();
  const display = `${fraunces ? `${fraunces}, ` : ""}Georgia, serif`;
  await Promise.all([document.fonts.load(`500 200px ${display}`, "0123456789"), document.fonts.load(`600 40px ${sans}`, "知拾")]).catch(() => {});
  return { sans, display };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function bloom(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, hexAlpha(color, alpha));
  g.addColorStop(0.55, hexAlpha(color, alpha * 0.45));
  g.addColorStop(1, hexAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function hexAlpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Paper, light from the corners and far hills along the bottom (as in the sidebar's horizon). */
function backdrop(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  bloom(ctx, CARD_W * 0.92, 40, 620, C.sun, 0.2);
  bloom(ctx, CARD_W * 0.1, 260, 520, C.sky, 0.16);
  bloom(ctx, CARD_W * 0.78, CARD_H * 0.62, 560, C.jade, 0.14);
  // Paper grain: a sparse, fixed scatter (the same on every card).
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = C.grain;
  for (let i = 0; i < 2400; i++) ctx.fillRect(rand() * CARD_W, rand() * CARD_H, 1.6, 1.6);
}

function hills(ctx: CanvasRenderingContext2D, y: number) {
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = hexAlpha(C.jade, 0.5);
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.bezierCurveTo(260, y - 70, 420, y - 90, 640, y - 30);
  ctx.bezierCurveTo(820, y + 20, 940, y - 40, CARD_W, y - 60);
  ctx.stroke();
  ctx.strokeStyle = hexAlpha(C.pine, 0.32);
  ctx.beginPath();
  ctx.moveTo(0, y + 46);
  ctx.bezierCurveTo(300, y - 4, 520, y - 6, 760, y + 30);
  ctx.bezierCurveTo(900, y + 50, 1000, y + 20, CARD_W, y + 26);
  ctx.stroke();
  // Two small pines on the near hill.
  const pine = (x: number, base: number, s: number) => {
    ctx.fillStyle = hexAlpha(C.pine, 0.45);
    ctx.beginPath();
    ctx.moveTo(x, base - 30 * s);
    ctx.lineTo(x - 13 * s, base - 8 * s);
    ctx.lineTo(x - 6 * s, base - 8 * s);
    ctx.lineTo(x - 16 * s, base + 8 * s);
    ctx.lineTo(x + 16 * s, base + 8 * s);
    ctx.lineTo(x + 6 * s, base - 8 * s);
    ctx.lineTo(x + 13 * s, base - 8 * s);
    ctx.closePath();
    ctx.fill();
  };
  pine(152, y + 4, 1.2);
  pine(196, y + 14, 0.9);
  ctx.restore();
}

/** Wraps text to `maxWidth` (character by character, which suits Chinese), at most `lines` lines. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, lines: number) {
  const out: string[] = [];
  let cur = "";
  for (const ch of text) {
    if (ctx.measureText(cur + ch).width > maxWidth && cur) {
      out.push(cur);
      cur = ch;
      if (out.length === lines) break;
    } else cur += ch;
  }
  if (out.length < lines && cur) out.push(cur);
  if (out.length === lines && out.join("").length < [...text].length) out[lines - 1] = `${out[lines - 1].slice(0, -1)}…`;
  return out;
}

const fmtDay = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;

export type DrawOptions = { fonts: Fonts; url: string | null; logo: HTMLImageElement | null };

export async function cardAssets(): Promise<Omit<DrawOptions, "url">> {
  const [fonts, logo] = await Promise.all([cardFonts(), loadImage("/brand/zhilecto-mark.png")]);
  return { fonts, logo };
}

/** The invitation shown at the bottom of every card (and used when copying the link). */
export function inviteLine(data: ShareCardData) {
  switch (data.kind) {
    case "weekly":
      return data.topics.length ? `我上周在知拾攻克了「${data.topics[0].name}」，你也来试试吧~` : "我上周在知拾坚持复习，你也来试试吧~";
    case "practice":
      return data.topics.length ? `我刚在知拾练了 ${data.total} 道题，攻克了「${data.topics[0].name}」，你也来试试吧~` : `我刚在知拾练了 ${data.total} 道题，你也来试试吧~`;
    case "exam": {
      const title = data.title.length > 16 ? `${data.title.slice(0, 15)}…` : data.title;
      return data.score !== null ? `我在知拾的「${title}」中拿到了 ${data.score} 分，你也来试试吧~` : `我在知拾完成了「${title}」，你也来试试吧~`;
    }
    case "recap":
      return data.topics.length
        ? `我的${periodName(data)}在知拾学习了 ${data.activeDays} 天，主攻「${data.topics[0].name}」，你也来试试吧~`
        : `我的${periodName(data)}在知拾学习了 ${data.activeDays} 天，你也来试试吧~`;
    case "garden":
      return data.bloomed
        ? `我${monthName(data.month)}在知拾种出了 ${data.picked} 天的花园，开了 ${data.bloomed} 朵花，你也来试试吧~`
        : `我${monthName(data.month)}在知拾种出了 ${data.picked} 天的花园，你也来试试吧~`;
  }
}

/** "2026-12" → "12 月". */
export const monthName = (month: string) => `${Number(month.slice(5, 7))} 月`;

/** The card's headline (the public page's title too). */
export function cardHeadline(d: ShareCardData) {
  switch (d.kind) {
    case "weekly":
      return `${d.name} 的一周：${d.total} 次学习`;
    case "practice":
      return `${d.name} 完成了 ${d.total} 道练习`;
    case "exam":
      return d.score !== null ? `${d.name} 在「${d.title}」中得了 ${d.score} 分` : `${d.name} 完成了「${d.title}」`;
    case "recap":
      return `${d.name} 的${periodName(d)}：${d.total} 次学习`;
    case "garden":
      return `${d.name} 的${monthName(d.month)}拾光花园：拾得 ${d.picked} 天`;
  }
}

const minutes = (ms: number | null) => (ms ? `${Math.max(1, Math.round(ms / 60000))} 分钟` : null);

export function drawCard(ctx: CanvasRenderingContext2D, data: ShareCardData, o: DrawOptions) {
  C = THEMES[data.theme ?? ""] ?? THEMES[""];
  const M = 88;
  const { sans } = o.fonts;
  backdrop(ctx);

  // Brand and date.
  if (o.logo) ctx.drawImage(o.logo, M, M - 4, 60, 46);
  ctx.fillStyle = C.ink;
  ctx.font = `600 42px ${sans}`;
  ctx.textBaseline = "middle";
  ctx.fillText("知拾", M + (o.logo ? 76 : 0), M + 19);
  ctx.textAlign = "right";
  ctx.fillStyle = C.ink3;
  ctx.font = `500 30px ${sans}`;
  ctx.fillText(
    data.kind === "weekly"
      ? `${fmtDay(data.from)} – ${fmtDay(data.to)}`
      : data.kind === "recap"
        ? data.ongoing
          ? `${data.key.replace("-", ".")} 至今`
          : data.key.replace("-", ".")
        : data.kind === "garden"
          ? data.month.replace("-", ".")
          : fmtDay(data.date),
    CARD_W - M,
    M + 19,
  );
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  if (data.kind === "weekly") drawWeekly(ctx, data, o, M);
  else if (data.kind === "recap") drawRecap(ctx, data, o, M);
  else if (data.kind === "garden") drawGarden(ctx, data, o, M);
  else drawResult(ctx, data, o, M);

  drawFooter(ctx, inviteLine(data), o, M);
}

/** The QR code's side in the footer (its white quiet zone included). */
const QR_SIZE = 196;

/**
 * Footer: the invitation (up to two lines) and the link, with the link's QR code (the brand mark
 * in its middle) in the bottom-right corner once there is a link.
 */
function drawFooter(ctx: CanvasRenderingContext2D, line: string, o: DrawOptions, M: number) {
  const { sans } = o.fonts;
  const qr = o.url ? QR_SIZE : 0;
  const textW = CARD_W - M * 2 - 96 - (qr ? qr - 8 : 0);
  ctx.font = `600 34px ${sans}`;
  const lines = wrap(ctx, line, textW, qr ? 3 : 2);
  const boxH = Math.max(112 + lines.length * 48, qr ? qr + 44 : 0);
  const fy = CARD_H - 88 - boxH;
  hills(ctx, fy - 70);
  roundRect(ctx, M, fy, CARD_W - M * 2, boxH, 36);
  ctx.fillStyle = hexAlpha(C.surface, 0.86);
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.ink;
  lines.forEach((l, i) => ctx.fillText(l, M + 48, fy + 72 + i * 48));
  ctx.fillStyle = o.url ? C.pine : C.ink3;
  ctx.font = `500 28px ${sans}`;
  const [shown] = wrap(ctx, o.url ? o.url.replace(/^https?:\/\//, "") : "知拾 · 拾起点滴，积累成知", textW, 1);
  ctx.fillText(shown, M + 48, fy + boxH - 44);
  if (o.url) drawQr(ctx, o.url, CARD_W - M - 22 - qr, fy + 22, qr, { fg: "#15201b", logo: o.logo });
}

export type InviteCardData = {
  /** Who invites (their name), or null for the site. */
  inviter: string | null;
  expiresAt: string;
  maxUses: number;
  theme?: string;
};

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
};

/** The invitation as a card: who invites, what 知拾 is, how long the link lasts, and its QR code. */
export function drawInviteCard(ctx: CanvasRenderingContext2D, d: InviteCardData, o: DrawOptions) {
  C = THEMES[d.theme ?? ""] ?? THEMES[""];
  const M = 88;
  const { sans, display } = o.fonts;
  backdrop(ctx);
  if (o.logo) ctx.drawImage(o.logo, M, M - 4, 60, 46);
  ctx.fillStyle = C.ink;
  ctx.font = `600 42px ${sans}`;
  ctx.textBaseline = "middle";
  ctx.fillText("知拾", M + (o.logo ? 76 : 0), M + 19);
  ctx.textAlign = "right";
  ctx.fillStyle = C.ink3;
  ctx.font = `500 30px ${sans}`;
  ctx.fillText("邀请函", CARD_W - M, M + 19);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  let y = 300;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  const [who] = wrap(ctx, d.inviter ? `${d.inviter} 邀请你` : "你收到一份邀请", CARD_W - M * 2, 1);
  ctx.fillText(who, M, y);
  y += 170;
  ctx.fillStyle = C.pine;
  ctx.font = `500 150px ${display}`;
  ctx.fillText("加入知拾", M - 6, y);
  y += 90;
  ctx.fillStyle = C.ink2;
  ctx.font = `400 38px ${sans}`;
  ctx.fillText("拾起点滴，积累成知。", M, y);

  // What it is, as three short lines with a dot each.
  y += 110;
  const points = ["整理题目与知识点，一处找到", "按记忆规律安排每天的复习", "练习、模拟考试，看见自己的进步"];
  ctx.font = `400 34px ${sans}`;
  for (const p of points) {
    ctx.fillStyle = C.jade;
    ctx.beginPath();
    ctx.arc(M + 10, y - 11, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.fillText(p, M + 40, y);
    y += 62;
  }

  y += 40;
  ctx.font = `500 30px ${sans}`;
  const chips = [`${fmtDate(d.expiresAt)} 前有效`, d.maxUses === 1 ? "仅限 1 人使用" : `可供 ${d.maxUses} 人使用`];
  let x = M;
  for (const t of chips) {
    const w = ctx.measureText(t).width + 52;
    roundRect(ctx, x, y - 42, w, 60, 30);
    ctx.fillStyle = C.pineSoft;
    ctx.fill();
    ctx.fillStyle = C.pine;
    ctx.fillText(t, x + 26, y - 1);
    x += w + 14;
  }

  drawFooter(ctx, "扫码或打开链接，即可注册知拾账号", o, M);
}

function drawWeekly(ctx: CanvasRenderingContext2D, d: Extract<ShareCardData, { kind: "weekly" }>, o: DrawOptions, M: number) {
  const { sans, display } = o.fonts;
  let y = 290;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  const [who] = wrap(ctx, `${d.name} 的一周`, CARD_W - M * 2, 1);
  ctx.fillText(who, M, y);

  // The figure.
  y += 230;
  ctx.fillStyle = C.pine;
  ctx.font = `500 240px ${display}`;
  const figure = String(d.total);
  ctx.fillText(figure, M - 8, y);
  const fw = ctx.measureText(figure).width;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  ctx.fillText("次学习", M + fw + 16, y - 14);

  y += 84;
  ctx.fillStyle = C.ink2;
  ctx.font = `400 36px ${sans}`;
  ctx.fillText(`学习 ${d.activeDays} 天 · 练了 ${d.questions} 道题 · ${d.familiar} 次熟悉`, M, y);

  // The week, a column a day.
  y += 70;
  const chartH = 260;
  const colW = (CARD_W - M * 2) / 7;
  const max = Math.max(...d.days, 1);
  const labels = ["一", "二", "三", "四", "五", "六", "日"];
  d.days.forEach((n, i) => {
    const cx = M + colW * i + colW / 2;
    const bw = colW * 0.46;
    const h = n ? Math.max(18, (n / max) * chartH) : 10;
    const top = y + chartH - h;
    if (n) {
      const g = ctx.createLinearGradient(0, top, 0, y + chartH);
      g.addColorStop(0, C.jade);
      g.addColorStop(1, C.pine);
      ctx.fillStyle = g;
    } else ctx.fillStyle = C.paper2;
    roundRect(ctx, cx - bw / 2, top, bw, h, Math.min(bw / 2, 14));
    ctx.fill();
    ctx.fillStyle = C.ink3;
    ctx.font = `500 28px ${sans}`;
    ctx.textAlign = "center";
    ctx.fillText(labels[i], cx, y + chartH + 48);
    if (n) {
      ctx.fillStyle = C.ink2;
      ctx.font = `500 26px ${display}`;
      ctx.fillText(String(n), cx, top - 14);
    }
    ctx.textAlign = "left";
  });

  // Topics and the streak.
  y += chartH + 120;
  let x = M;
  ctx.font = `500 30px ${sans}`;
  for (const t of d.topics) {
    const w = ctx.measureText(t.name).width + 52;
    if (x + w > CARD_W - M) break;
    roundRect(ctx, x, y - 42, w, 60, 30);
    ctx.fillStyle = C.pineSoft;
    ctx.fill();
    ctx.fillStyle = C.pine;
    ctx.fillText(t.name, x + 26, y - 1);
    x += w + 14;
  }
  if (d.streak > 1) {
    ctx.fillStyle = C.ink3;
    ctx.font = `500 30px ${sans}`;
    ctx.textAlign = "right";
    ctx.fillText(`连续 ${d.streak} 天`, CARD_W - M, y - 1);
    ctx.textAlign = "left";
  }
}

/** A month or a year: the figure, how it went, the period as columns, the main topics. */
function drawRecap(ctx: CanvasRenderingContext2D, d: RecapCard, o: DrawOptions, M: number) {
  const { sans, display } = o.fonts;
  let y = 290;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  const [who] = wrap(ctx, `${d.name} 的${periodName(d)}`, CARD_W - M * 2, 1);
  ctx.fillText(who, M, y);

  y += 230;
  ctx.fillStyle = C.pine;
  ctx.font = `500 240px ${display}`;
  const figure = String(d.total);
  ctx.fillText(figure, M - 8, y);
  const fw = ctx.measureText(figure).width;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  ctx.fillText("次学习", M + fw + 16, y - 14);

  y += 84;
  ctx.fillStyle = C.ink2;
  ctx.font = `400 36px ${sans}`;
  const parts = [`学习 ${d.activeDays} 天`, `练了 ${d.questions} 道题`, d.bestStreak > 1 && `最长连续 ${d.bestStreak} 天`];
  ctx.fillText(parts.filter(Boolean).join(" · "), M, y);

  // The period, a column a day (month) or a month (year).
  y += 70;
  const chartH = 220;
  const n = d.series.length;
  const gap = d.period === "year" ? 18 : 6;
  const colW = (CARD_W - M * 2 - gap * (n - 1)) / n;
  const max = Math.max(...d.series, 1);
  d.series.forEach((v, i) => {
    const x = M + i * (colW + gap);
    const h = v ? Math.max(12, (v / max) * chartH) : 8;
    const top = y + chartH - h;
    if (v) {
      const g = ctx.createLinearGradient(0, top, 0, y + chartH);
      g.addColorStop(0, C.jade);
      g.addColorStop(1, C.pine);
      ctx.fillStyle = g;
    } else ctx.fillStyle = C.paper2;
    roundRect(ctx, x, top, colW, h, Math.min(colW / 2, 12));
    ctx.fill();
    // Labels: every month of a year; the 1st, 10th, 20th and last day of a month.
    const label = d.period === "year" ? String(i + 1) : i === 0 || i === 9 || i === 19 || i === n - 1 ? String(i + 1) : "";
    if (label) {
      ctx.fillStyle = C.ink3;
      ctx.font = `500 26px ${sans}`;
      ctx.textAlign = "center";
      ctx.fillText(label, x + colW / 2, y + chartH + 44);
      ctx.textAlign = "left";
    }
  });

  y += chartH + 120;
  let x = M;
  ctx.font = `500 30px ${sans}`;
  for (const t of d.topics.slice(0, 3)) {
    const w = ctx.measureText(t.name).width + 52;
    if (x + w > CARD_W - M) break;
    roundRect(ctx, x, y - 42, w, 60, 30);
    ctx.fillStyle = C.pineSoft;
    ctx.fill();
    ctx.fillStyle = C.pine;
    ctx.fillText(t.name, x + 26, y - 1);
    x += w + 14;
  }
}

/** A practice session or an exam: who, the big figure (questions or score), what it covered. */
function drawResult(ctx: CanvasRenderingContext2D, d: PracticeCard | ExamCard, o: DrawOptions, M: number) {
  const { sans, display } = o.fonts;
  let y = 290;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  const [who] = wrap(ctx, d.kind === "exam" ? `${d.name} · ${d.title}` : `${d.name} 的一次练习`, CARD_W - M * 2, 1);
  ctx.fillText(who, M, y);

  y += 250;
  const figure = d.kind === "exam" ? (d.score !== null ? String(d.score) : "✓") : String(d.total);
  const unit = d.kind === "exam" ? (d.score !== null ? "分" : "已交卷") : "道题";
  ctx.fillStyle = C.pine;
  ctx.font = `500 260px ${display}`;
  ctx.fillText(figure, M - 8, y);
  const fw = ctx.measureText(figure).width;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 48px ${sans}`;
  ctx.fillText(unit, M + fw + 18, y - 16);

  // A ring of how it went: share right (exam) or familiar (practice), with its figure.
  const share = d.kind === "exam" ? (d.total ? d.correct / d.total : 0) : d.total ? d.familiar / d.total : 0;
  const cx = CARD_W - M - 120;
  const cy = y - 110;
  ctx.lineWidth = 22;
  ctx.lineCap = "round";
  ctx.strokeStyle = C.paper2;
  ctx.beginPath();
  ctx.arc(cx, cy, 100, 0, Math.PI * 2);
  ctx.stroke();
  if (share > 0) {
    const g = ctx.createLinearGradient(cx - 100, cy + 100, cx + 100, cy - 100);
    g.addColorStop(0, C.jade);
    g.addColorStop(1, C.pine);
    ctx.strokeStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 100, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, share));
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.fillStyle = C.ink;
  ctx.font = `500 56px ${display}`;
  ctx.fillText(`${Math.round(share * 100)}%`, cx, cy + 8);
  ctx.fillStyle = C.ink3;
  ctx.font = `500 26px ${sans}`;
  ctx.fillText(d.kind === "exam" ? "答对" : "熟悉", cx, cy + 50);
  ctx.textAlign = "left";

  y += 96;
  ctx.fillStyle = C.ink2;
  ctx.font = `400 36px ${sans}`;
  const parts =
    d.kind === "exam"
      ? [`共 ${d.total} 道`, `答对 ${d.correct} 道`, minutes(d.elapsedMs) && `用时 ${minutes(d.elapsedMs)}`]
      : [`熟悉 ${d.familiar} 道`, d.accuracy !== null && `客观题正确率 ${Math.round(d.accuracy * 100)}%`, minutes(d.elapsedMs) && `用时 ${minutes(d.elapsedMs)}`];
  ctx.fillText(parts.filter(Boolean).join(" · "), M, y);

  // The topics it covered.
  y += 110;
  ctx.fillStyle = C.ink3;
  ctx.font = `500 30px ${sans}`;
  if (d.topics.length) ctx.fillText(d.kind === "exam" ? "考查专题" : "练习专题", M, y);
  y += 70;
  let x = M;
  ctx.font = `500 32px ${sans}`;
  for (const t of d.topics) {
    const w = ctx.measureText(t.name).width + 56;
    if (x + w > CARD_W - M) break;
    roundRect(ctx, x, y - 46, w, 66, 33);
    ctx.fillStyle = C.pineSoft;
    ctx.fill();
    ctx.fillStyle = C.pine;
    ctx.fillText(t.name, x + 28, y - 1);
    x += w + 14;
  }
}

/** Mixes two hex colours (t of b), as color-mix does on the page. */
function mix(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) => Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

type Stage = "empty" | "rest" | "sprout" | "grown" | "bloom" | "future";

/**
 * A day's plant, as the 拾光日历 draws it (the same 24-unit paths), at (x, y) the square's top
 * left and `size` its side.
 */
function drawPlant(ctx: CanvasRenderingContext2D, stage: Stage, kind: string, x: number, y: number, size: number) {
  if (stage === "future") return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const jade = C.jade;
  const pine = C.pine;
  const stroke = (d: string, color: string, w: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke(new Path2D(d));
  };
  const fill = (d: string, color: string) => {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(d));
  };
  const ellipse = (cx: number, cy: number, rx: number, ry: number, rot: number, about: [number, number], color: string) => {
    ctx.save();
    ctx.translate(about[0], about[1]);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.translate(-about[0], -about[1]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  };
  const blossom = (cx: number, cy: number, r: number, color: string, heart: string, notch = false) => {
    for (const a of [0, 72, 144, 216, 288]) ellipse(cx, cy - r * 0.95, r * 0.62, notch ? r * 0.78 : r * 0.7, a, [cx, cy], color);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = heart;
    ctx.fill();
  };
  const soil = () => stroke("M8.5 21h7", C.line, 1.5);
  const bark = mix(C.ink2, "#b8743a", 0.45);

  if (stage === "empty") {
    ctx.beginPath();
    ctx.arc(12, 19.5, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = mix(C.line, C.ink3, 0.35);
    ctx.fill();
  } else if (stage === "rest") {
    ctx.setLineDash([2, 1.6]);
    ctx.beginPath();
    ctx.roundRect(6.5, 8, 11, 13, 2.6);
    ctx.fillStyle = hexAlpha(jade, 0.14);
    ctx.fill();
    ctx.strokeStyle = jade;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    fill("M9.5 17.5c0-3.6 2.3-5.6 5.2-5.8.2 3.3-1.8 5.8-5.2 5.8z", hexAlpha(jade, 0.7));
  } else if (stage === "sprout") {
    soil();
    if (kind === "bamboo") fill("M10 21c.4-3.6 1.1-6.4 2-8.6.9 2.2 1.6 5 2 8.6z", mix(jade, "#c98a4b", 0.35));
    else {
      stroke("M12 21v-5.5", jade, 1.6);
      fill("M12 16.2c-.5-2.4-2.5-3.7-5-3.3.4 2.4 2.5 3.7 5 3.3z", jade);
      fill("M12 15.4c.5-2.1 2.4-3.3 4.6-3 .4 2.1-2.3 3.3-4.6 3z", mix(jade, pine, 0.25));
    }
  } else {
    soil();
    const bloom = stage === "bloom";
    if (kind === "bamboo") {
      ctx.fillStyle = mix(jade, pine, 0.3);
      ctx.beginPath();
      ctx.roundRect(10.4, bloom ? 5 : 6.5, 2, bloom ? 16 : 14.5, 1);
      ctx.fill();
      ctx.fillStyle = jade;
      ctx.beginPath();
      ctx.roundRect(13.8, 10.5, 1.6, 10.5, 0.8);
      ctx.fill();
      for (const yy of [10, 14, 18]) stroke(`M10.2 ${yy}h2.4`, pine, 0.8);
      fill("M12.3 10c2.2-2.3 4.6-2.8 7.2-2.1-2.3 1.9-4.7 2.6-7.2 2.1z", jade);
      fill("M10.5 13.8c-2.1-2-4.5-2.4-7-1.6 2.3 1.8 4.6 2.3 7 1.6z", mix(jade, pine, 0.3));
      if (bloom)
        for (const [cx, cy, r] of [
          [19.2, 8.6, 1.3],
          [3.9, 12.9, 1.1],
          [20.4, 15.8, 0.9],
        ]) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = C.sun;
          ctx.fill();
        }
    } else if (kind === "plum") {
      stroke("M12 21v-5.6l-3.2-3.6.5-4.3M12 15.4l3.6-3.4-.4-3.6M15.6 12l2.6-.9", bark, 1.5);
      if (bloom) {
        blossom(9.3, 7.3, 2.1, "#d94c62", C.sun);
        blossom(15.3, 8.2, 1.9, "#d94c62", C.sun);
        blossom(18.4, 11.1, 1.4, "#d94c62", C.sun);
      } else
        for (const [cx, cy, r] of [
          [9.3, 7.2, 1.2],
          [15.2, 8.2, 1.1],
          [18.3, 11.1, 0.9],
        ]) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = "#d94c62";
          ctx.fill();
        }
    } else if (kind === "sakura") {
      stroke("M12 21v-6l-3.6-3.8M12 15l3.2-4.2.8-3.2M15.2 10.8l2.8.4", bark, 1.4);
      if (bloom) {
        blossom(8, 10.3, 2.2, "#f2a2bd", "#e0698f", true);
        blossom(16, 6.9, 2.1, "#f2a2bd", "#e0698f", true);
        blossom(18.6, 11.4, 1.5, "#f2a2bd", "#e0698f", true);
      } else {
        fill("M8.4 11.2c-.4-1.9-1.9-2.9-3.8-2.6.3 1.9 1.9 2.9 3.8 2.6z", jade);
        fill("M16 7.6c.3-1.8 1.8-2.8 3.6-2.5-.3 1.8-1.8 2.8-3.6 2.5z", mix(jade, pine, 0.25));
        ctx.beginPath();
        ctx.arc(18.2, 11.2, 1.1, 0, Math.PI * 2);
        ctx.fillStyle = "#f2a2bd";
        ctx.fill();
      }
    } else {
      stroke(bloom ? "M12 21V8.5" : "M12 21V6.5", pine, 1.6);
      fill("M12 17.6c-.6-2.7-2.8-4.1-5.6-3.7.4 2.7 2.8 4.1 5.6 3.7z", jade);
      fill("M12 16.6c.6-2.6 2.8-4 5.5-3.6-.4 2.6-2.8 4-5.5 3.6z", mix(jade, pine, 0.3));
      if (bloom) {
        for (const a of [0, 72, 144, 216, 288]) ellipse(12, 4.6, 1.7, 2.3, a, [12, 6.9], C.sun);
        ctx.beginPath();
        ctx.arc(12, 6.9, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = mix(C.sun, "#c2622d", 0.45);
        ctx.fill();
      } else {
        fill("M12 12.4c-.5-2.2-2.3-3.3-4.5-3 .3 2.2 2.3 3.3 4.5 3z", mix(jade, pine, 0.2));
        fill("M12 11.2c.4-2 2.1-3.1 4.2-2.8-.4 2-2.1 3.1-4.2 2.8z", pine);
      }
    }
  }
  ctx.restore();
}

/** A month of the 拾光日历: who, the days picked, then the month as a field of plants. */
function drawGarden(ctx: CanvasRenderingContext2D, d: GardenCard, o: DrawOptions, M: number) {
  const { sans, display } = o.fonts;
  let y = 280;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  const [who] = wrap(ctx, `${d.name} 的${monthName(d.month)}拾光花园`, CARD_W - M * 2, 1);
  ctx.fillText(who, M, y);

  y += 170;
  const figure = String(d.picked);
  ctx.fillStyle = C.pine;
  ctx.font = `500 170px ${display}`;
  ctx.fillText(figure, M - 6, y);
  const fw = ctx.measureText(figure).width;
  ctx.fillStyle = C.ink2;
  ctx.font = `500 44px ${sans}`;
  ctx.fillText("天拾得", M + fw + 16, y - 12);
  ctx.fillStyle = C.ink3;
  ctx.font = `400 32px ${sans}`;
  const parts = [`达标 ${d.reached} 天`, d.bloomed && `开花 ${d.bloomed} 天`, d.best > 1 && `最长连续 ${d.best} 天`, d.sunnyWeeks && `${d.sunnyWeeks} 个晴朗周`].filter(Boolean);
  ctx.fillText(parts.join(" · "), M, y + 62);

  // The month, Monday first; a sunny week's row is lit.
  const top = y + 120;
  const colW = (CARD_W - M * 2) / 7;
  const rowH = 78;
  ctx.fillStyle = C.ink3;
  ctx.font = `500 24px ${sans}`;
  ctx.textAlign = "center";
  ["一", "二", "三", "四", "五", "六", "日"].forEach((w, i) => ctx.fillText(w, M + colW * i + colW / 2, top));
  ctx.textAlign = "left";
  const first = new Date(`${d.month}-01T00:00:00Z`);
  const pad = (first.getUTCDay() + 6) % 7;
  const stageOf = (i: number): Stage => {
    const day = `${d.month}-${String(i + 1).padStart(2, "0")}`;
    const c = d.days[i];
    if (day > d.to) return "future";
    if (c.count >= d.goal * 2) return "bloom";
    if (c.count >= d.goal) return "grown";
    if (c.count > 0) return "sprout";
    return c.rest ? "rest" : "empty";
  };
  const rows = Math.ceil((pad + d.days.length) / 7);
  for (let r = 0; r < rows; r++) {
    const rowY = top + 18 + r * rowH;
    const idx = Array.from({ length: 7 }, (_, c) => r * 7 + c - pad);
    if (idx.every((i) => i >= 0 && i < d.days.length && stageOf(i) !== "future" && d.days[i].count > 0)) {
      roundRect(ctx, M - 6, rowY, CARD_W - M * 2 + 12, rowH - 6, 20);
      ctx.fillStyle = hexAlpha(C.sun, 0.16);
      ctx.fill();
    }
    idx.forEach((i, c) => {
      if (i < 0 || i >= d.days.length) return;
      const cx = M + colW * c;
      const st = stageOf(i);
      ctx.fillStyle = st === "future" ? hexAlpha(C.ink3, 0.4) : C.ink3;
      ctx.font = `500 20px ${sans}`;
      ctx.fillText(String(i + 1), cx + 10, rowY + 26);
      drawPlant(ctx, st, d.plant, cx + colW / 2 - 30, rowY + 10, 60);
    });
  }
}
