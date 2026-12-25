import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { LIMITS } from "@/lib/validation/limits";
import { ensureTags, ensureTopic } from "@/features/taxonomy/service";
import { createKnowledge } from "@/features/knowledge/service";
import { jsonOrNull } from "@/features/questions/service";
import { saveAttachment } from "@/features/attachments/service";
import { attachmentUrl } from "@/features/attachments/media";
import { parseAnkiPackage } from "./anki";
import { readBatch, rewriteLocalImages, type BatchDoc, type BatchFile } from "./markdown-batch";
import { resolveMarkdownTaxonomy } from "./markdown";
import { releaseExternalIds } from "@/features/trash/service";
import { normalizePrompt, parseQuestionCsv, parseQuestionXlsx, type CsvParseResult, type CsvQuestionRow, type DuplicateDecision } from "./csv";

export type DuplicateMatch = { kind: "external_id" | "prompt"; existingId: string; existingPrompt: string };

export type CsvPreviewRow = {
  line: number;
  type: CsvQuestionRow["type"];
  externalId: string | null;
  prompt: string;
  topic: string;
  tags: string[];
  difficulty: string;
  duplicate: DuplicateMatch | null;
  knowledgeTitles?: string[];
};

/** Exact title matching scoped to the current account; never choose an arbitrary duplicate. */
async function resolveImportedKnowledge(tx: Tx, rows: CsvQuestionRow[]) {
  const titles = [...new Set(rows.flatMap((row) => row.knowledgeTitles ?? []))];
  const matches: { id: string; title: string }[] = [];
  // Bound parameter counts even when 1,000 rows each reference many different titles.
  for (let i = 0; i < titles.length; i += 500) {
    matches.push(...await tx<{ id: string; title: string }[]>`
      SELECT id, title FROM knowledge_items WHERE ${tx.owner()} AND deleted_at IS NULL AND title IN ${tx.in(titles.slice(i, i + 500))}`);
  }
  const byTitle = new Map<string, string[]>();
  for (const match of matches) byTitle.set(match.title, [...(byTitle.get(match.title) ?? []), match.id]);
  const errors = rows.flatMap((row) => (row.knowledgeTitles ?? []).flatMap((title) => {
    const count = byTitle.get(title)?.length ?? 0;
    return count === 1 ? [] : [{ line: row.line, column: "knowledge_titles", message: count
      ? `知识点“${title}”有多个同名条目，请先消除歧义。`
      : `找不到知识点“${title}”，请先导入知识点或核对完整标题。` }];
  }));
  return { byTitle, errors };
}

export type CsvPreview = {
  fileDigest: string;
  total: number;
  rows: CsvPreviewRow[];
  errors: { line: number; column?: string; message: string }[];
  warnings: string[];
  fatal?: string;
  duplicateCount: number;
};

export type ImportResult = { created: number; overwritten: number; skipped: number; answerChanged: string[] };

export function digest(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

/** A question file: CSV text, or an Excel workbook (base64, as sent by the browser). */
export type QuestionSource = { format: "csv"; text: string } | { format: "xlsx" | "apkg"; data: string };

function parseSource(src: QuestionSource): { parsed: CsvParseResult; fileDigest: string } {
  if (src.format === "csv") return { parsed: parseQuestionCsv(src.text), fileDigest: digest(src.text) };
  const bytes = new Uint8Array(Buffer.from(src.data, "base64"));
  return { parsed: src.format === "apkg" ? parseAnkiPackage(bytes) : parseQuestionXlsx(bytes), fileDigest: digest(bytes) };
}

async function findDuplicates(tx: Tx, rows: CsvQuestionRow[]): Promise<Map<number, DuplicateMatch>> {
  const out = new Map<number, DuplicateMatch>();
  const ext = rows.filter((r) => r.externalId).map((r) => r.externalId!);
  const byExt = new Map<string, { id: string; prompt: string }>();
  if (ext.length) {
    const found = await tx<{ id: string; externalId: string; prompt: string }[]>`
      SELECT id, external_id, substr(prompt, 1, 200) AS prompt FROM questions
      WHERE ${tx.owner()} AND deleted_at IS NULL AND external_id IN ${tx.in(ext)}`;
    for (const f of found) byExt.set(f.externalId, f);
  }
  const prompts = rows.filter((r) => !r.externalId).map((r) => normalizePrompt(r.prompt));
  const byPrompt = new Map<string, { id: string; prompt: string }>();
  if (prompts.length) {
    // Same normalization as normalizePrompt(): unified newlines, trimmed spaces. Oldest match wins.
    const found = await tx<{ id: string; norm: string; prompt: string }[]>`
      SELECT id, norm, prompt FROM (
        SELECT id, trim(replace(replace(prompt, ${"\r\n"}, ${"\n"}), ${"\r"}, ${"\n"})) AS norm,
          substr(prompt, 1, 200) AS prompt, created_at
        FROM questions WHERE ${tx.owner()} AND deleted_at IS NULL
      ) q WHERE norm IN ${tx.in(prompts)}
      ORDER BY created_at, id`;
    for (const f of found) if (!byPrompt.has(f.norm)) byPrompt.set(f.norm, f);
  }
  for (const r of rows) {
    if (r.externalId) {
      const m = byExt.get(r.externalId);
      if (m) out.set(r.line, { kind: "external_id", existingId: m.id, existingPrompt: m.prompt });
    } else {
      const m = byPrompt.get(normalizePrompt(r.prompt));
      if (m) out.set(r.line, { kind: "prompt", existingId: m.id, existingPrompt: m.prompt });
    }
  }
  return out;
}

/** Validates and matches duplicates without writing anything. */
export async function previewCsv(tx: Tx, text: string): Promise<CsvPreview> {
  return previewQuestions(tx, { format: "csv", text });
}

export async function previewQuestions(tx: Tx, src: QuestionSource): Promise<CsvPreview> {
  const { parsed, fileDigest } = parseSource(src);
  const base = { fileDigest, errors: parsed.errors, warnings: parsed.warnings, fatal: parsed.fatal };
  if (parsed.fatal) return { ...base, total: 0, rows: [], duplicateCount: 0 };
  const dups = await findDuplicates(tx, parsed.rows);
  const links = await resolveImportedKnowledge(tx, parsed.rows);
  return {
    ...base,
    errors: [...parsed.errors, ...links.errors].sort((a, b) => a.line - b.line),
    total: parsed.rows.length + new Set(parsed.errors.map((e) => e.line)).size,
    duplicateCount: dups.size,
    rows: parsed.rows.map((r) => ({
      type: r.type,
      line: r.line,
      externalId: r.externalId,
      prompt: r.prompt.slice(0, 200),
      topic: r.topic,
      tags: r.tags,
      difficulty: r.difficulty,
      duplicate: dups.get(r.line) ?? null,
      ...(r.knowledgeTitles?.length ? { knowledgeTitles: r.knowledgeTitles } : {}),
    })),
  };
}

/**
 * Claims an import job id. Returns the stored result if this request id was already processed
 * (a retry), or null when this transaction now owns the job. A concurrent duplicate waits on the
 * unique index until the first transaction finishes.
 */
export async function claimImportJob(
  tx: Tx,
  ownerId: string,
  requestId: string,
  kind: "questions_csv" | "questions_xlsx" | "knowledge_md" | "knowledge_batch" | "backup_restore" | "backup_merge" | "offline_sync",
  fileName: string | null,
  fileDigest: string,
): Promise<unknown | null> {
  const inserted = await tx`
    INSERT INTO import_jobs (owner_id, request_id, kind, file_name, file_digest, result)
    VALUES (${ownerId}, ${requestId}, ${kind}, ${fileName}, ${fileDigest}, ${tx.json({})})
    ON CONFLICT (owner_id, request_id) DO NOTHING
    RETURNING id`;
  if (inserted.length) return null;
  const [job] = await tx<{ result: unknown; fileDigest: string | null; kind: string }[]>`
    SELECT result, file_digest, kind FROM import_jobs WHERE ${tx.owner()} AND request_id = ${requestId}`;
  if (job.kind !== kind || job.fileDigest !== fileDigest) {
    throw new ActionFailure("CONFLICT", "该导入任务标识已用于其他文件，请重新上传。");
  }
  return job.result;
}

export async function finishImportJob(tx: Tx, requestId: string, result: unknown) {
  await tx`
    UPDATE import_jobs SET result = ${tx.json(JSON.parse(JSON.stringify(result)))} WHERE ${tx.owner()} AND request_id = ${requestId}`;
}

type CommitOptions = { requestId: string; fileName: string | null; decisions: Record<string, DuplicateDecision>; defaultDecision: DuplicateDecision };

export async function commitCsv(tx: Tx, ownerId: string, input: CommitOptions & { text: string }) {
  return commitQuestions(tx, ownerId, { ...input, source: { format: "csv", text: input.text } });
}

/** Imports all valid rows in the caller's transaction; any failure rolls back everything. */
export async function commitQuestions(
  tx: Tx,
  ownerId: string,
  input: CommitOptions & { source: QuestionSource },
): Promise<ImportResult & { replayed: boolean }> {
  // Never trust the preview: parse and validate again on the server.
  const { parsed, fileDigest } = parseSource(input.source);
  // Binary sources (Excel, Anki) share one job kind; the file digest tells them apart.
  const kind = input.source.format === "csv" ? "questions_csv" : "questions_xlsx";
  const prior = await claimImportJob(tx, ownerId, input.requestId, kind, input.fileName, fileDigest);
  if (prior) return { ...(prior as ImportResult), replayed: true };

  if (parsed.fatal) throw new ActionFailure("VALIDATION", parsed.fatal);
  if (parsed.errors.length) {
    throw new ActionFailure("VALIDATION", `文件中有 ${parsed.errors.length} 处错误，请修正后重新上传。`);
  }
  const dups = await findDuplicates(tx, parsed.rows);
  const links = await resolveImportedKnowledge(tx, parsed.rows);
  if (links.errors.length) throw new ActionFailure("VALIDATION", links.errors[0].message);
  const result: ImportResult = { created: 0, overwritten: 0, skipped: 0, answerChanged: [] };

  await releaseExternalIds(tx, parsed.rows.map((r) => r.externalId));
  for (const [index, row] of parsed.rows.entries()) {
    const dup = dups.get(row.line);
    const decision = dup ? (input.decisions[String(row.line)] ?? input.defaultDecision) : null;
    if (dup && decision === "skip") {
      result.skipped++;
      continue;
    }
    const topicId = await ensureTopic(tx, ownerId, row.topic);
    let questionId: string;
    if (dup && decision === "overwrite") {
      const [before] = await tx<{ answerMd: string; keyPointsMd: string; answerKey: unknown }[]>`
        SELECT answer_md, key_points_md, answer_key FROM questions WHERE ${tx.owner()} AND id = ${dup.existingId}${tx.forUpdate()}`;
      // Content is replaced; learning records are kept. Pitfalls and personal answers are not in the CSV.
      await tx`
        UPDATE questions SET prompt = ${row.prompt}, key_points_md = ${row.keyPointsMd}, answer_md = ${row.answerMd},
          type = ${row.type}, options = ${jsonOrNull(tx, row.options)}, answer_key = ${jsonOrNull(tx, row.answerKey)},
          topic_id = ${topicId}, difficulty = ${row.difficulty}, source_url = ${row.sourceUrl}, source_note = ${row.sourceNote},
          external_id = COALESCE(${row.externalId}, external_id), updated_at = ${tx.now}, version = version + 1
        WHERE ${tx.owner()} AND id = ${dup.existingId}`;
      questionId = dup.existingId;
      if (before && (before.answerMd !== row.answerMd || before.keyPointsMd !== row.keyPointsMd || JSON.stringify(before.answerKey) !== JSON.stringify(row.answerKey))) {
        result.answerChanged.push(questionId);
      }
      await tx`DELETE FROM question_tags WHERE ${tx.owner()} AND question_id = ${questionId}`;
      result.overwritten++;
    } else {
      // New row, or "keep both": a fresh UUID; a conflicting external_id is cleared.
      const externalId = dup && dup.kind === "external_id" ? null : row.externalId;
      // Millisecond-staggered creation times keep the file order for the "new questions" queue.
      const createdAt = new Date(tx.now.getTime() - (parsed.rows.length - index));
      const [created] = await tx<{ id: string }[]>`
        INSERT INTO questions (owner_id, topic_id, external_id, type, prompt, options, answer_key, key_points_md, answer_md,
          difficulty, source_url, source_note, created_at, updated_at)
        VALUES (${ownerId}, ${topicId}, ${externalId}, ${row.type}, ${row.prompt}, ${jsonOrNull(tx, row.options)},
          ${jsonOrNull(tx, row.answerKey)}, ${row.keyPointsMd}, ${row.answerMd}, ${row.difficulty},
          ${row.sourceUrl}, ${row.sourceNote}, ${createdAt}, ${tx.now})
        RETURNING id`;
      questionId = created.id;
      result.created++;
    }
    const tagIds = await ensureTags(tx, ownerId, row.tags);
    if (tagIds.length) {
      await tx`INSERT INTO question_tags ${tx.values(tagIds.map((tagId) => ({ ownerId, questionId, tagId })))} ON CONFLICT DO NOTHING`;
    }
    // Non-empty titles replace links on overwrite; old/empty files retain existing links.
    if (row.knowledgeTitles?.length) {
      await tx`DELETE FROM question_knowledge WHERE ${tx.owner()} AND question_id = ${questionId}`;
      const knowledgeIds = row.knowledgeTitles.map((title) => links.byTitle.get(title)![0]);
      await tx`INSERT INTO question_knowledge ${tx.values(knowledgeIds.map((knowledgeId) => ({ ownerId, questionId, knowledgeId })))}`;
    }
  }
  await finishImportJob(tx, input.requestId, result);
  return { ...result, replayed: false };
}

// ---------------------------------------------------------------------------
// Batch Markdown / ZIP knowledge import
// ---------------------------------------------------------------------------

export type BatchPreviewDoc = {
  path: string;
  title: string;
  summary: string;
  topic: string;
  tags: string[];
  bodyChars: number;
  titleFromFile: boolean;
  imagesFound: number;
  imagesMissing: string[];
  duplicateOf: { id: string; title: string } | "batch" | null;
  error?: string;
};

export type BatchPreview = { digest: string; docs: BatchPreviewDoc[]; fatal?: string; ignored: number; imageBytes: number };

const titleKey = (t: string) => t.trim().toLowerCase();

async function batchDuplicates(tx: Tx, docs: BatchDoc[]) {
  const titles = [...new Set(docs.filter((d) => !d.error).map((d) => titleKey(d.title)))];
  const existing = titles.length
    ? await tx<{ id: string; title: string; key: string }[]>`
        SELECT id, title, lower(trim(title)) AS key FROM knowledge_items
        WHERE ${tx.owner()} AND deleted_at IS NULL AND lower(trim(title)) IN ${tx.in(titles)}`
    : [];
  const byKey = new Map(existing.map((e) => [e.key, { id: e.id, title: e.title }]));
  const seen = new Set<string>();
  return docs.map((d) => {
    const k = titleKey(d.title);
    const dup = byKey.get(k) ?? (seen.has(k) ? ("batch" as const) : null);
    seen.add(k);
    return dup;
  });
}

export function batchDigest(files: BatchFile[]) {
  const h = createHash("sha256");
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) h.update(f.path).update("\0").update(f.bytes);
  return h.digest("hex");
}

export async function previewKnowledgeBatch(tx: Tx, files: BatchFile[], fatal?: string): Promise<BatchPreview> {
  const digestValue = batchDigest(files);
  if (fatal) return { digest: digestValue, docs: [], fatal, ignored: 0, imageBytes: 0 };
  const batch = readBatch(files);
  const dups = await batchDuplicates(tx, batch.docs);
  const used = new Set(batch.docs.flatMap((d) => d.images.flatMap((i) => (i.resolved ? [i.resolved] : []))));
  return {
    digest: digestValue,
    fatal: batch.fatal,
    ignored: batch.ignored,
    imageBytes: [...used].reduce((n, p) => n + (batch.images.get(p)?.byteLength ?? 0), 0),
    docs: batch.docs.map((d, i) => ({
      path: d.path,
      title: d.title,
      summary: d.summary,
      topic: d.topic,
      tags: d.tags,
      bodyChars: d.bodyMd.length,
      titleFromFile: d.titleFromFile,
      imagesFound: d.images.filter((x) => x.resolved).length,
      imagesMissing: d.images.filter((x) => !x.resolved).map((x) => x.raw),
      duplicateOf: dups[i],
      error: d.error,
    })),
  };
}

export type BatchResult = { created: number; skipped: number; failed: number; images: number; missingImages: number };

/**
 * Creates one knowledge item per selected document; referenced images become attachments and
 * their Markdown links are rewritten. Everything happens in the caller's transaction.
 */
export async function commitKnowledgeBatch(
  tx: Tx,
  ownerId: string,
  input: { requestId: string; files: BatchFile[]; fileName: string | null; skip: string[]; topic: string; tags: string[] },
): Promise<BatchResult & { replayed: boolean }> {
  const prior = await claimImportJob(tx, ownerId, input.requestId, "knowledge_batch", input.fileName, batchDigest(input.files));
  if (prior) return { ...(prior as BatchResult), replayed: true };
  const batch = readBatch(input.files);
  if (batch.fatal) throw new ActionFailure("VALIDATION", batch.fatal);
  const skip = new Set(input.skip);
  const result: BatchResult = { created: 0, skipped: 0, failed: 0, images: 0, missingImages: 0 };
  const attachmentFor = new Map<string, string>();
  for (const doc of batch.docs) {
    if (doc.error) {
      result.failed++;
      continue;
    }
    if (skip.has(doc.path)) {
      result.skipped++;
      continue;
    }
    const taxonomy = resolveMarkdownTaxonomy(doc, input);
    if (taxonomy.error) throw new ActionFailure("VALIDATION", `${doc.path}：${taxonomy.error}`);
    const urls = new Map<string, string>();
    for (const img of doc.images) {
      if (!img.resolved) {
        result.missingImages++;
        continue;
      }
      let url = attachmentFor.get(img.resolved);
      if (!url) {
        const saved = await saveAttachment(tx, ownerId, batch.images.get(img.resolved)!, img.resolved.split("/").pop() ?? null);
        url = attachmentUrl(saved.id);
        attachmentFor.set(img.resolved, url);
        result.images++;
      }
      urls.set(img.raw, url);
    }
    await createKnowledge(tx, ownerId, {
      title: doc.title,
      summary: rewriteLocalImages(doc.summary, urls).slice(0, LIMITS.summaryMax),
      bodyMd: rewriteLocalImages(doc.bodyMd, urls),
      topic: taxonomy.topic,
      tags: taxonomy.tags,
      sourceUrl: doc.sourceUrl ?? null,
      sourceNote: `导入自 ${doc.path}`.slice(0, LIMITS.sourceNoteMax),
      questionIds: [],
    });
    result.created++;
  }
  await finishImportJob(tx, input.requestId, result);
  return { ...result, replayed: false };
}
