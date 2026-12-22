/**
 * How people reach whoever runs this site, set by the deployer (SUPPORT_CONTACT): an email
 * address, a web address, or any text (a WeChat ID, a group name). Shown where the app cannot
 * help by itself, e.g. a forgotten password on a site without email.
 */
export type SupportContact = { text: string; href: string | null };

export function supportContact(raw = process.env.SUPPORT_CONTACT): SupportContact | null {
  const text = raw?.trim().slice(0, 200);
  if (!text) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return { text, href: `mailto:${text}` };
  if (/^https?:\/\/\S+$/i.test(text)) return { text, href: text };
  return { text, href: null };
}
