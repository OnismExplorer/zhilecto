import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Outgoing email (password reset links, sign-up confirmation). Optional: configured by
 *   SMTP_URL   smtps://user:password@smtp.example.com:465  (or smtp://…:587 with STARTTLS)
 *   MAIL_FROM  知拾 <noreply@example.com>
 *   APP_URL    https://zhilecto.example.com  — every link in a message is built from it, never
 *              from the request's Host header (which a client controls).
 * Without all three, the site keeps working as before: sign-ups need no confirmation and a
 * forgotten password is reset by an administrator.
 */
type MailConfig = { url: string; from: string; origin: string };

function config(): MailConfig | null {
  const url = process.env.SMTP_URL?.trim();
  const from = process.env.MAIL_FROM?.trim();
  const origin = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (!url || !from || !origin) return null;
  return { url, from, origin };
}

export const mailConfigured = () => config() !== null;

/** An absolute link into the site for a message (APP_URL + path). */
export function mailLink(path: string) {
  const c = config();
  if (!c) throw new Error("Mail is not configured");
  return c.origin + path;
}

let cached: { url: string; transport: Transporter } | null = null;
function transport(url: string) {
  if (cached?.url !== url) cached = { url, transport: nodemailer.createTransport(url) };
  return cached.transport;
}

export type Message = { to: string; subject: string; text: string; html: string; headers?: Record<string, string> };

export async function sendMail(message: Message) {
  const c = config();
  if (!c) throw new Error("Mail is not configured");
  await transport(c.url).sendMail({ from: c.from, ...message, headers: { "Auto-Submitted": "auto-generated", ...message.headers } });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/**
 * A plain message with one button: a heading, a few lines, the link (also written out for
 * clients that block buttons) and a closing note. Inline styles only — mail clients ignore
 * stylesheets.
 */
export function actionMail(input: { to: string; subject: string; heading: string; lines: string[]; action: string; href: string; note: string }): Message {
  const text = [input.heading, "", ...input.lines, "", `${input.action}：${input.href}`, "", input.note, "", "—— 知拾 Zhilecto"].join("\n");
  const html = `<!doctype html><html lang="zh-CN"><body style="margin:0;background:#f4f1ea;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;color:#1f2a24">
<div style="max-width:480px;margin:0 auto;background:#fffdf8;border-radius:16px;padding:32px 28px;border:1px solid #e6e0d4">
<p style="margin:0 0 20px;font-size:13px;letter-spacing:.08em;color:#5b6b62">知拾 · ZHILECTO</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.4">${esc(input.heading)}</h1>
${input.lines.map((l) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.7;color:#3b4740">${esc(l)}</p>`).join("\n")}
<p style="margin:24px 0"><a href="${esc(input.href)}" style="display:inline-block;background:#2f5d4a;color:#fff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 22px;border-radius:12px">${esc(input.action)}</a></p>
<p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:#7a857f">按钮打不开时，复制这个链接到浏览器：<br><span style="word-break:break-all">${esc(input.href)}</span></p>
<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#7a857f">${esc(input.note)}</p>
</div></body></html>`;
  return { to: input.to, subject: input.subject, text, html };
}
