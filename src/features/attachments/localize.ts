import "server-only";
import { withUser } from "@/lib/db";
import { LIMITS } from "@/lib/validation/limits";
import { safeFetchBytes, SafeFetchError } from "@/lib/safe-fetch";
import { ActionFailure } from "@/lib/action";
import { attachmentUrl } from "./media";
import { saveAttachment } from "./service";

const IMAGE_RE = /!\[[^\]]*\]\((https:\/\/[^\s)]+)/g;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function externalImages(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(IMAGE_RE)].map((m) => m[1]))];
}

/** Rewrites image references (not plain links) from external URLs to attachment URLs. */
export function rewriteImages(markdown: string, map: Map<string, string>): string {
  let out = markdown;
  for (const [from, to] of map) out = out.replace(new RegExp(`(!\\[[^\\]]*\\]\\()${escapeRe(from)}`, "g"), `$1${to}`);
  return out;
}

export type Fetcher = (url: string) => Promise<{ bytes: Uint8Array }>;
const defaultFetcher: Fetcher = (url) => safeFetchBytes(url, { maxBytes: LIMITS.imageMaxBytes });

export type LocalizeResult = {
  found: number;
  saved: number;
  failed: { url: string; reason: string }[];
  updatedQuestions: number;
  updatedKnowledge: number;
  remaining: number;
};

const Q_FIELDS = ["prompt", "keyPointsMd", "answerMd", "personalAnswerMd", "pitfallsMd"] as const;

/**
 * Archives external HTTPS images used in the user's Markdown as private attachments, so they are
 * part of backups and keep working if the original host disappears. Network fetches happen
 * outside database transactions.
 */
export async function localizeExternalImages(userId: string, fetcher: Fetcher = defaultFetcher, limit = 100): Promise<LocalizeResult> {
  const marker = "%](https://%";
  const scan = await withUser(userId, async (tx) => {
    const qs = await tx<{ id: string; text: string }[]>`
      SELECT id, prompt || ' ' || key_points_md || ' ' || answer_md || ' ' || personal_answer_md || ' ' || pitfalls_md AS text
      FROM questions WHERE ${tx.owner()} AND (prompt || key_points_md || answer_md || personal_answer_md || pitfalls_md) LIKE ${marker}`;
    const ks = await tx<{ id: string; text: string }[]>`
      SELECT id, summary || ' ' || body_md AS text FROM knowledge_items WHERE ${tx.owner()} AND (summary || body_md) LIKE ${marker}`;
    return [...qs, ...ks];
  });
  const all = [...new Set(scan.flatMap((r) => externalImages(r.text)))];
  const batch = all.slice(0, limit);
  const fetched = new Map<string, Uint8Array>();
  const failed: LocalizeResult["failed"] = [];
  for (let i = 0; i < batch.length; i += 4) {
    await Promise.all(
      batch.slice(i, i + 4).map(async (url) => {
        try {
          fetched.set(url, (await fetcher(url)).bytes);
        } catch (err) {
          failed.push({ url, reason: err instanceof SafeFetchError ? err.message : "无法下载" });
        }
      }),
    );
  }

  return withUser(userId, async (tx) => {
    const map = new Map<string, string>();
    for (const [url, bytes] of fetched) {
      try {
        const saved = await saveAttachment(tx, userId, bytes, decodeURIComponent(url.split("/").pop() ?? "").slice(0, 200) || null);
        map.set(url, attachmentUrl(saved.id));
      } catch (err) {
        if (!(err instanceof ActionFailure)) throw err;
        failed.push({ url, reason: err.message });
      }
    }
    let updatedQuestions = 0;
    let updatedKnowledge = 0;
    if (map.size) {
      const questions = await tx<Record<(typeof Q_FIELDS)[number] | "id", string>[]>`
        SELECT id, prompt, key_points_md, answer_md, personal_answer_md, pitfalls_md FROM questions
        WHERE ${tx.owner()} AND (prompt || key_points_md || answer_md || personal_answer_md || pitfalls_md) LIKE ${marker}`;
      for (const q of questions) {
        const next = Object.fromEntries(Q_FIELDS.map((f) => [f, rewriteImages(q[f], map)])) as Record<(typeof Q_FIELDS)[number], string>;
        if (Q_FIELDS.every((f) => next[f] === q[f])) continue;
        await tx`
          UPDATE questions SET prompt = ${next.prompt}, key_points_md = ${next.keyPointsMd}, answer_md = ${next.answerMd},
            personal_answer_md = ${next.personalAnswerMd}, pitfalls_md = ${next.pitfallsMd}, updated_at = ${tx.now}, version = version + 1
          WHERE ${tx.owner()} AND id = ${q.id}`;
        updatedQuestions++;
      }
      const knowledge = await tx<{ id: string; summary: string; bodyMd: string }[]>`
        SELECT id, summary, body_md FROM knowledge_items WHERE ${tx.owner()} AND (summary || body_md) LIKE ${marker}`;
      for (const k of knowledge) {
        const summary = rewriteImages(k.summary, map);
        const bodyMd = rewriteImages(k.bodyMd, map);
        if (summary === k.summary && bodyMd === k.bodyMd) continue;
        await tx`
          UPDATE knowledge_items SET summary = ${summary}, body_md = ${bodyMd}, updated_at = ${tx.now}, version = version + 1
          WHERE ${tx.owner()} AND id = ${k.id}`;
        updatedKnowledge++;
      }
    }
    return { found: all.length, saved: map.size, failed, updatedQuestions, updatedKnowledge, remaining: Math.max(0, all.length - batch.length) };
  });
}
