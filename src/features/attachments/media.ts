/**
 * Content sniffing for uploads: the stored type comes from the bytes, never from the file name
 * or the browser. SVG and other active formats are not accepted.
 */
export type MediaKind = "image" | "audio";
export type Sniffed = { kind: MediaKind; mime: string; ext: string };

const startsWith = (b: Uint8Array, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

export function sniffMedia(b: Uint8Array): Sniffed | null {
  if (b.length < 12) return null;
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "image", mime: "image/png", ext: "png" };
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a") return { kind: "image", mime: "image/gif", ext: "gif" };
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return { kind: "image", mime: "image/webp", ext: "webp" };
  if (ascii(b, 4, 8) === "ftyp") {
    const brand = ascii(b, 8, 12);
    if (brand === "avif" || brand === "avis") return { kind: "image", mime: "image/avif", ext: "avif" };
    // Other ISO-BMFF brands (M4A, isom, iso5/6 from Safari's recorder …) are treated as audio/mp4;
    // they are only accepted where audio is allowed.
    if (/^[\x20-\x7e]{4}$/.test(brand)) return { kind: "audio", mime: "audio/mp4", ext: "m4a" };
  }
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return { kind: "audio", mime: "audio/webm", ext: "webm" };
  if (ascii(b, 0, 4) === "OggS") return { kind: "audio", mime: "audio/ogg", ext: "ogg" };
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WAVE") return { kind: "audio", mime: "audio/wav", ext: "wav" };
  if (ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { kind: "audio", mime: "audio/mpeg", ext: "mp3" };
  return null;
}

export const ATTACHMENT_URL_RE = /\/api\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;

export const attachmentUrl = (id: string) => `/api/attachments/${id}`;

/** Attachment ids referenced from Markdown. */
export function referencedAttachments(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(ATTACHMENT_URL_RE)].map((m) => m[1]))];
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
