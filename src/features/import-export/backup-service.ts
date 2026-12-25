import "server-only";
import { readSynonyms, SYNONYM_LIMITS } from "@/lib/synonyms";
import { createHash, randomUUID } from "node:crypto";
import { strFromU8, strToU8, Zip, ZipPassThrough } from "fflate";
import { unpackArchive } from "@/lib/archive-worker";
import { mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import { lockAccount } from "@/lib/db/account-lock";
import { toSnake } from "@/lib/db/sql";
import { ActionFailure } from "@/lib/action";
import { labelColorSchema, TAXONOMY_DESCRIPTION_MAX } from "@/lib/taxonomy";
import { MAX_JOBS, MAX_ROUNDS } from "@/features/jobs/service";
import { MODES, ROUND_OUTCOMES, STAGES } from "@/features/jobs/stages";
import { MAX_PROJECTS, MAX_RESUMES, MAX_TALKS, projectSchema, reportSchema, RESUME_MAX, MATERIAL_MAX, turnSchema } from "@/features/resume/shared";
import { MAX_RETRO_QUESTIONS } from "@/features/plans/retro";
import { LIMITS } from "@/lib/validation/limits";
import { attachmentQuota, storageUsed } from "@/features/attachments/service";
import { sniffMedia } from "@/features/attachments/media";
import { normalizePrompt, type DuplicateDecision } from "./csv";
import { claimImportJob, digest } from "./import-service";
import { rebuildActivity } from "@/features/engagement/service";
import { jsonOrNull } from "@/features/questions/service";
import { QUESTION_TYPES, responseSchema, TYPE_LABEL, validateTypeData } from "@/lib/question-types";
import { codingCasesSchema } from "@/lib/coding-task";

/**
 * Full backup (GOAL §7.3, extended):
 *   v3 — v2 plus question types (options / answer keys), finished exams and the wrong-answer book;
 *   v2 — a ZIP with backup.json and attachments/<id>.<ext> (images and interview recordings);
 *   v1 — the original JSON-only format, still accepted for restore.
 * Restore works into an empty account (exact copy, verified by counts) or merges into an
 * account that already has content (duplicates matched like imports; skip / overwrite / keep both).
 */
export const BACKUP_SCHEMA_VERSION = 3;

/** What a backup deliberately does not contain (shown before export). */
export const BACKUP_EXCLUSIONS = [
  "密码、登录会话与 GitHub 绑定等认证数据",
  "未结束的练习会话与进行中的考试",
  "浏览器中的本机草稿与离线题包",
  "AI 助手中尚未确认的草稿",
  "共享题库本身（他人的内容）与订阅关系；已复制到你题库中的题目照常包含",
];

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

const TABLE_QUERIES = {
  topics: (tx: Tx) => tx`SELECT id, name, color, description, parent_id, sort_order, created_at, updated_at FROM topics WHERE ${tx.owner()} ORDER BY sort_order, created_at, id`,
  tags: (tx: Tx) => tx`SELECT id, name, color, description, created_at FROM tags WHERE ${tx.owner()} ORDER BY created_at, id`,
  questions: (tx: Tx) => tx`
    SELECT id, topic_id, external_id, title, judge_cases, type, prompt, options, answer_key, key_points_md, answer_md, personal_answer_md, pitfalls_md,
      difficulty, source_url, source_note, archived_at, deleted_at, starred_at, created_at, updated_at
    FROM questions WHERE ${tx.owner()} ORDER BY created_at, id`,
  knowledge_items: (tx: Tx) => tx`
    SELECT id, topic_id, title, summary, body_md, source_url, source_note, archived_at, deleted_at, starred_at, last_viewed_at,
      created_at, updated_at FROM knowledge_items WHERE ${tx.owner()} ORDER BY created_at, id`,
  question_tags: (tx: Tx) => tx`SELECT question_id, tag_id FROM question_tags WHERE ${tx.owner()} ORDER BY question_id, tag_id`,
  knowledge_tags: (tx: Tx) => tx`SELECT knowledge_id, tag_id FROM knowledge_tags WHERE ${tx.owner()} ORDER BY knowledge_id, tag_id`,
  question_knowledge: (tx: Tx) => tx`
    SELECT question_id, knowledge_id, created_at FROM question_knowledge WHERE ${tx.owner()} ORDER BY created_at, question_id`,
  review_states: (tx: Tx) => tx`
    SELECT question_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at, stability, memory_difficulty
    FROM review_states WHERE ${tx.owner()} ORDER BY question_id`,
  review_logs: (tx: Tx) => tx`
    SELECT id, question_id, rating, reviewed_at, previous_due_at, next_due_at, interval_seconds, familiar_streak,
      was_new, algorithm_version, source, stability, memory_difficulty
    FROM review_logs WHERE ${tx.owner()} ORDER BY reviewed_at, id`,
  review_reset_events: (tx: Tx) => tx`
    SELECT id, question_id, reset_at, previous_state FROM review_reset_events WHERE ${tx.owner()} ORDER BY reset_at, id`,
  knowledge_review_states: (tx: Tx) => tx`
    SELECT knowledge_id, last_rating, familiar_streak, review_count, last_reviewed_at, due_at, stability, memory_difficulty
    FROM knowledge_review_states WHERE ${tx.owner()} ORDER BY knowledge_id`,
  knowledge_review_logs: (tx: Tx) => tx`
    SELECT id, knowledge_id, rating, reviewed_at, next_due_at, interval_seconds, was_new, algorithm_version
    FROM knowledge_review_logs WHERE ${tx.owner()} ORDER BY reviewed_at, id`,
  study_plans: (tx: Tx) => tx`
    SELECT id, name, target_role, CAST(target_date AS TEXT) AS target_date, daily_goal, notes, status, created_at, updated_at
    FROM study_plans WHERE ${tx.owner()} ORDER BY created_at, id`,
  study_plan_topics: (tx: Tx) => tx`SELECT plan_id, topic_id FROM study_plan_topics WHERE ${tx.owner()} ORDER BY plan_id, topic_id`,
  job_applications: (tx: Tx) => tx`
    SELECT id, company, role, stage, CAST(applied_on AS TEXT) AS applied_on, link, place, salary, jd, notes, plan_id, created_at, updated_at
    FROM job_applications WHERE ${tx.owner()} ORDER BY created_at, id`,
  job_rounds: (tx: Tx) => tx`
    SELECT id, job_id, name, starts_at, minutes, mode, place, note, outcome, reviewed_at, review_note, question_ids, created_at, updated_at
    FROM job_rounds WHERE ${tx.owner()} ORDER BY created_at, id`,
  resumes: (tx: Tx) => tx`SELECT id, name, content, projects, created_at, updated_at FROM resumes WHERE ${tx.owner()} ORDER BY created_at, id`,
  resume_talks: (tx: Tx) => tx`
    SELECT id, resume_id, job_id, title, material, depth, turns, report, status, created_at, ended_at
    FROM resume_talks WHERE ${tx.owner()} AND status <> 'active' ORDER BY created_at, id`,
  attachments: (tx: Tx) => tx`
    SELECT id, kind, mime, byte_size, sha256, file_name, created_at FROM attachments WHERE ${tx.owner()} ORDER BY created_at, id`,
  interview_sessions: (tx: Tx) => tx`
    SELECT id, title, mode, seconds_per_question, status, created_at, ended_at
    FROM interview_sessions WHERE ${tx.owner()} AND status <> 'active' ORDER BY created_at, id`,
  interview_answers: (tx: Tx) => tx`
    SELECT a.id, a.session_id, a.question_id, a.position, a.status, a.audio_attachment_id, a.transcript, a.duration_ms,
      a.rating, a.answered_at, a.rated_at, a.followups, a.ai_feedback
    FROM interview_answers a JOIN interview_sessions s ON s.id = a.session_id
    WHERE ${tx.owner("a")} AND s.status <> 'active' ORDER BY a.session_id, a.position`,
  exams: (tx: Tx) => tx`
    SELECT id, title, config, duration_seconds, status, started_at, deadline_at, submitted_at, auto_submitted, elapsed_ms
    FROM exams WHERE ${tx.owner()} AND status = 'submitted' ORDER BY started_at, id`,
  exam_items: (tx: Tx) => tx`
    SELECT i.id, i.exam_id, i.question_id, i.position, i.option_order, i.response, i.flagged, i.is_correct, i.score,
      i.self_rating, i.ai_feedback, i.answered_at
    FROM exam_items i JOIN exams e ON e.id = i.exam_id
    WHERE ${tx.owner("i")} AND e.status = 'submitted' ORDER BY i.exam_id, i.position`,
  question_notes: (tx: Tx) => tx`SELECT question_id, body_md, created_at, updated_at FROM question_notes WHERE ${tx.owner()} ORDER BY created_at, question_id`,
  wrong_book: (tx: Tx) => tx`
    SELECT question_id, wrong_count, correct_streak, last_source, added_at, last_wrong_at, resolved_at
    FROM wrong_book WHERE ${tx.owner()} ORDER BY added_at, question_id`,
} as const;

type TableName = keyof typeof TABLE_QUERIES;

/** Rows come back camelCased; the backup format uses the database's snake_case names. */
function snakeRows(rows: readonly Record<string, unknown>[]) {
  return rows.map((r) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [toSnake(k), v instanceof Date ? v.toISOString() : v])),
  );
}

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
};

/** One consistent snapshot (REPEATABLE READ on PostgreSQL; SQLite transactions are serialized). */
async function snapshot(userId: string, saveFile?: (name: string, bytes: Uint8Array) => Promise<void>) {
  return withUser(
    userId,
    async (tx) => {
      const [p] = await tx<{ timezone: string; dailyNewLimit: number; scheduler: string; schedulerParams: unknown; searchSynonyms: string | null }[]>`
        SELECT timezone, daily_new_limit, scheduler, scheduler_params, search_synonyms FROM profiles WHERE ${tx.owner()}`;
      const tables = {} as Record<TableName, Record<string, unknown>[]>;
      for (const [key, query] of Object.entries(TABLE_QUERIES) as [TableName, (tx: Tx) => PromiseLike<Record<string, unknown>[]>][]) {
        tables[key] = snakeRows(await query(tx));
      }
      if (saveFile) {
        for (const a of tables.attachments) {
          const [row] = await tx<{ data: Buffer }[]>`SELECT data FROM attachments WHERE ${tx.owner()} AND id = ${a.id as string}`;
          await saveFile(`attachments/${a.id}.${EXT[a.mime as string] ?? "bin"}`, row.data);
        }
      }
      const head = {
        schema_version: BACKUP_SCHEMA_VERSION,
        app: "zhilecto",
        exported_at: new Date().toISOString(),
        excludes: BACKUP_EXCLUSIONS,
        counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
        profile: p
          ? { timezone: p.timezone, daily_new_limit: p.dailyNewLimit, scheduler: p.scheduler, scheduler_params: p.schedulerParams ?? {}, search_synonyms: readSynonyms(p.searchSynonyms) }
          : null,
      };
      const json = JSON.stringify({ ...head, ...tables });
      // 只交付本应用能恢复的备份，避免下载完成后才发现数量或字节上限不兼容。
      if (Buffer.byteLength(json) > LIMITS.backupMaxBytes) throw new ActionFailure("VALIDATION", "备份内容超过 50 MB，请使用数据库级备份。");
      const checked = backupSchema.safeParse(JSON.parse(json));
      if (!checked.success) throw new ActionFailure("VALIDATION", `当前数据超出备份恢复范围：${checked.error.issues[0]?.message}。请使用数据库级备份。`);
      return json;
    },
    { isolation: "repeatable read", readOnly: true },
  );
}

/** backup.json alone (attachments listed but their bytes omitted). */
export async function exportBackup(userId: string): Promise<string> {
  return snapshot(userId);
}

/** 测试与内部调用用的完整字节；HTTP 下载使用下面的流式接口。 */
export async function exportBackupArchive(userId: string): Promise<Uint8Array> {
  return new Uint8Array(await new Response(await exportBackupStream(userId)).arrayBuffer());
}

/**
 * 一致性快照先逐附件落到临时目录，再按下载背压输出 ZIP。
 * 内存不持有整套附件，慢下载也不持续占用数据库事务；取消及异常都会清理临时文件。
 */
export async function exportBackupStream(userId: string, onClose: () => void = () => {}): Promise<ReadableStream<Uint8Array>> {
  const dir = await mkdtemp(path.join(tmpdir(), "zhilecto-backup-"));
  const files: { name: string; file: string }[] = [];
  let total = 0;
  let cleaned: Promise<void> | undefined;
  const cleanup = () => cleaned ??= rm(dir, { recursive: true, force: true }).finally(onClose);
  try {
    const save = async (name: string, bytes: Uint8Array) => {
      if (files.length >= LIMITS.backupArchiveMaxEntries) throw new ActionFailure("VALIDATION", "备份文件数量超过恢复上限，请使用数据库级备份。");
      // ZIP 本地头、描述符和中央目录也占空间，按 UTF-8 名称预留准确上界。
      total += bytes.byteLength + 128 + Buffer.byteLength(name) * 2;
      if (total > LIMITS.backupArchiveMaxBytes) throw new ActionFailure("VALIDATION", "完整备份超过 600 MB，请使用数据库级备份。");
      const file = path.join(dir, String(files.length));
      await writeFile(file, bytes);
      files.push({ name, file });
    };
    const json = await snapshot(userId, save);
    await save("backup.json", strToU8(json));
    // 临时快照最多保留 10 分钟，防止客户端不读取也不取消而长期占用磁盘。
    async function* chunks() {
      const pending: Uint8Array[] = [];
      const zip = new Zip((error, bytes) => { if (error) throw error; pending.push(bytes); });
      try {
        for (const { name, file } of files) {
          const entry = new ZipPassThrough(name);
          zip.add(entry);
          for (const bytes of pending.splice(0)) yield bytes;
          for await (const bytes of createReadStream(file, { highWaterMark: 64 * 1024 })) {
            entry.push(bytes, false);
            for (const output of pending.splice(0)) yield output;
          }
          entry.push(new Uint8Array(), true);
          for (const bytes of pending.splice(0)) yield bytes;
        }
        zip.end();
        for (const bytes of pending.splice(0)) yield bytes;
      } finally {
        zip.terminate();
        await cleanup();
      }
    }
    const iterator = chunks();
    const expiry = setTimeout(() => { void iterator.return(undefined); void cleanup(); }, 10 * 60_000);
    expiry.unref();
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const result = await iterator.next();
          if (result.done) { clearTimeout(expiry); controller.close(); }
          else controller.enqueue(result.value);
        } catch (error) { clearTimeout(expiry); controller.error(error); await cleanup(); }
      },
      async cancel() { clearTimeout(expiry); await iterator.return(undefined); await cleanup(); },
    });
  } catch (error) { await cleanup(); throw error; }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

// Timestamps become Date objects so both drivers store them in their canonical UTC form.
const ts = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), "时间格式无效")
  .transform((v) => new Date(v));
const tsNull = ts.nullable();
const tsOpt = ts.nullable().optional().default(null);
const id = z.string().min(1).max(64);
const rating = z.enum(["again", "hard", "good"]);
const text = (max: number) => z.string().max(max);
const optText = (max: number) => z.string().max(max).nullable();
const num = z.number().finite().nullable().optional().default(null);

/** Topic / tag colour and description (backups before they existed have neither). */
const taxonomySettings = {
  color: labelColorSchema.nullable().optional().default(null),
  description: z.string().max(TAXONOMY_DESCRIPTION_MAX).optional().default(""),
};

const backupSchema = z.object({
  schema_version: z.union([z.literal(1), z.literal(2), z.literal(3)], "备份版本不受支持"),
  profile: z
    .object({
      timezone: z.string().max(64),
      daily_new_limit: z.number().int().min(0).max(20),
      scheduler: z.enum(["fixed", "fsrs"]).optional().default("fixed"),
      scheduler_params: z.record(z.string(), z.unknown()).optional().default({}),
      search_synonyms: z.array(z.array(z.string().max(SYNONYM_LIMITS.word)).max(SYNONYM_LIMITS.words)).max(SYNONYM_LIMITS.groups).optional().default([]),
    })
    .nullable()
    .optional(),
  topics: z.array(z.object({ id, name: z.string().trim().min(1).max(LIMITS.topicNameMax), ...taxonomySettings, parent_id: id.nullable().optional().default(null), sort_order: z.number().int(), created_at: ts, updated_at: ts })),
  tags: z.array(z.object({ id, name: z.string().trim().min(1).max(LIMITS.tagNameMax), ...taxonomySettings, created_at: ts })),
  questions: z
    .array(
      z.object({
        id,
        topic_id: id.nullable(),
        external_id: optText(LIMITS.externalIdMax),
        type: z.enum(QUESTION_TYPES).optional().default("essay"),
        options: z.unknown().optional().default(null),
        answer_key: z.unknown().optional().default(null),
        title: z.string().max(LIMITS.titleMax).default(""),
        judge_cases: codingCasesSchema.default([]),
        prompt: z.string().refine((v) => v.trim().length > 0, "题干为空").pipe(text(LIMITS.promptMax)),
        key_points_md: text(LIMITS.markdownMax),
        answer_md: z.string().refine((v) => v.trim().length > 0, "答案为空").pipe(text(LIMITS.markdownMax)),
        personal_answer_md: text(LIMITS.markdownMax),
        pitfalls_md: text(LIMITS.markdownMax),
        difficulty: z.enum(["easy", "medium", "hard"]),
        source_url: optText(LIMITS.sourceUrlMax),
        source_note: optText(LIMITS.sourceNoteMax),
        archived_at: tsNull,
        deleted_at: tsOpt,
        starred_at: tsOpt,
        created_at: ts,
        updated_at: ts,
      }),
    )
    .max(LIMITS.backupMaxQuestions, `题目超过 ${LIMITS.backupMaxQuestions} 道`),
  knowledge_items: z
    .array(
      z.object({
        id,
        topic_id: id.nullable(),
        title: z.string().trim().min(1).max(LIMITS.titleMax),
        summary: text(LIMITS.summaryMax),
        body_md: z.string().refine((v) => v.trim().length > 0, "正文为空").pipe(text(LIMITS.markdownMax)),
        source_url: optText(LIMITS.sourceUrlMax),
        source_note: optText(LIMITS.sourceNoteMax),
        archived_at: tsNull,
        deleted_at: tsOpt,
        starred_at: tsOpt,
        last_viewed_at: tsNull,
        created_at: ts,
        updated_at: ts,
      }),
    )
    .max(LIMITS.backupMaxKnowledge, `知识点超过 ${LIMITS.backupMaxKnowledge} 条`),
  question_tags: z.array(z.object({ question_id: id, tag_id: id })),
  knowledge_tags: z.array(z.object({ knowledge_id: id, tag_id: id })),
  question_knowledge: z.array(z.object({ question_id: id, knowledge_id: id, created_at: ts })),
  review_states: z.array(
    z.object({
      question_id: id,
      last_rating: rating.nullable(),
      familiar_streak: z.number().int().min(0),
      review_count: z.number().int().min(0),
      last_reviewed_at: tsNull,
      due_at: tsNull,
      stability: num,
      memory_difficulty: num,
    }),
  ),
  review_logs: z
    .array(
      z.object({
        id,
        question_id: id,
        rating,
        reviewed_at: ts,
        previous_due_at: tsNull,
        next_due_at: ts,
        interval_seconds: z.number().int().positive(),
        familiar_streak: z.number().int().min(0),
        was_new: z.boolean(),
        algorithm_version: z.string().max(40),
        source: z.enum(["practice", "offline", "interview"]).optional().default("practice"),
        stability: num,
        memory_difficulty: num,
      }),
    )
    .max(LIMITS.backupMaxReviewLogs, `自评记录超过 ${LIMITS.backupMaxReviewLogs} 条`),
  review_reset_events: z.array(z.object({ id, question_id: id, reset_at: ts, previous_state: z.unknown() })),
  knowledge_review_states: z
    .array(
      z.object({
        knowledge_id: id,
        last_rating: rating.nullable(),
        familiar_streak: z.number().int().min(0),
        review_count: z.number().int().min(0),
        last_reviewed_at: tsNull,
        due_at: tsNull,
        stability: num,
        memory_difficulty: num,
      }),
    )
    .optional()
    .default([]),
  knowledge_review_logs: z
    .array(
      z.object({
        id,
        knowledge_id: id,
        rating,
        reviewed_at: ts,
        next_due_at: ts,
        interval_seconds: z.number().int().positive(),
        was_new: z.boolean(),
        algorithm_version: z.string().max(40),
      }),
    )
    .max(LIMITS.backupMaxReviewLogs)
    .optional()
    .default([]),
  study_plans: z
    .array(
      z.object({
        id,
        name: z.string().trim().min(1).max(60),
        target_role: z.string().max(60),
        target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        daily_goal: z.number().int().min(1).max(100),
        notes: z.string().max(2000),
        status: z.enum(["active", "archived"]),
        created_at: ts,
        updated_at: ts,
      }),
    )
    .max(200)
    .optional()
    .default([]),
  study_plan_topics: z.array(z.object({ plan_id: id, topic_id: id })).optional().default([]),
  job_applications: z
    .array(
      z.object({
        id,
        company: z.string().trim().min(1).max(80),
        role: z.string().max(80),
        stage: z.enum(STAGES),
        applied_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        // Shown as a link: nothing but web addresses.
        link: z.string().max(1000).regex(/^(https?:\/\/\S+)?$/i),
        place: z.string().max(60),
        salary: z.string().max(60),
        jd: z.string().max(8000),
        notes: z.string().max(2000),
        plan_id: id.nullable(),
        created_at: ts,
        updated_at: ts,
      }),
    )
    .max(MAX_JOBS)
    .optional()
    .default([]),
  job_rounds: z
    .array(
      z.object({
        id,
        job_id: id,
        name: z.string().trim().min(1).max(40),
        starts_at: tsNull,
        minutes: z.number().int().min(5).max(600),
        mode: z.enum(MODES),
        place: z.string().max(500),
        note: z.string().max(2000),
        outcome: z.enum(ROUND_OUTCOMES),
        reviewed_at: tsNull,
        review_note: z.string().max(1000),
        question_ids: z.array(id).max(MAX_RETRO_QUESTIONS),
        created_at: ts,
        updated_at: ts,
      }),
    )
    .max(MAX_JOBS * MAX_ROUNDS)
    .optional()
    .default([]),
  resumes: z
    .array(z.object({ id, name: z.string().trim().min(1).max(80), content: z.string().min(1).max(RESUME_MAX), projects: z.array(projectSchema).max(MAX_PROJECTS), created_at: ts, updated_at: ts }))
    .max(MAX_RESUMES)
    .optional()
    .default([]),
  resume_talks: z
    .array(
      z.object({
        id,
        resume_id: id.nullable(),
        job_id: id.nullable(),
        title: z.string().min(1).max(120),
        material: z.string().max(MATERIAL_MAX),
        depth: z.number().int().min(1).max(20),
        turns: z.array(turnSchema).max(20),
        report: reportSchema.nullable(),
        status: z.literal("completed"),
        created_at: ts,
        ended_at: tsNull,
      }),
    )
    .max(MAX_TALKS)
    .optional()
    .default([]),
  attachments: z
    .array(
      z.object({
        id,
        kind: z.enum(["image", "audio"]),
        mime: z.string().max(100),
        byte_size: z.number().int().positive(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
        file_name: z.string().max(255).nullable(),
        created_at: ts,
      }),
    )
    .max(20_000)
    .optional()
    .default([]),
  interview_sessions: z
    .array(
      z.object({
        id,
        title: z.string().min(1).max(100),
        mode: z.enum(["voice", "text"]),
        seconds_per_question: z.number().int().min(30).max(1800).nullable(),
        status: z.enum(["completed", "abandoned"]),
        created_at: ts,
        ended_at: tsNull,
      }),
    )
    .max(5000)
    .optional()
    .default([]),
  interview_answers: z
    .array(
      z.object({
        id,
        session_id: id,
        question_id: id,
        position: z.number().int().min(1),
        status: z.enum(["pending", "answered", "skipped"]),
        audio_attachment_id: id.nullable(),
        transcript: z.string().max(20000),
        duration_ms: z.number().int().min(0).nullable(),
        rating: rating.nullable(),
        answered_at: tsNull,
        rated_at: tsNull,
        // AI follow-ups and their summary (added later; older backups have none).
        followups: z
          .array(z.object({ prompt: z.string().max(500), remark: z.string().max(300), answer: z.string().max(10000), status: z.enum(["pending", "answered", "skipped"]) }))
          .max(5)
          .optional()
          .default([]),
        ai_feedback: z.unknown().nullable().optional().default(null),
      }),
    )
    .max(50_000)
    .optional()
    .default([]),
  exams: z
    .array(
      z.object({
        id,
        title: z.string().min(1).max(100),
        config: z.record(z.string(), z.unknown()),
        duration_seconds: z.number().int().min(60).max(21600).nullable(),
        status: z.literal("submitted"),
        started_at: ts,
        deadline_at: tsNull,
        submitted_at: tsNull,
        auto_submitted: z.boolean(),
        elapsed_ms: z.number().int().min(0).nullable(),
      }),
    )
    .max(5000)
    .optional()
    .default([]),
  exam_items: z
    .array(
      z.object({
        id,
        exam_id: id,
        question_id: id,
        position: z.number().int().min(1),
        option_order: z.array(z.string().max(16)).max(10).nullable(),
        response: responseSchema.nullable(),
        flagged: z.boolean(),
        is_correct: z.boolean().nullable(),
        score: z.number().min(0).max(1).nullable(),
        self_rating: rating.nullable(),
        ai_feedback: z.unknown().nullable(),
        answered_at: tsNull,
      }),
    )
    .max(100_000)
    .optional()
    .default([]),
  question_notes: z
    .array(z.object({ question_id: id, body_md: z.string().max(20_000), created_at: ts, updated_at: ts }))
    .optional()
    .default([]),
  wrong_book: z
    .array(
      z.object({
        question_id: id,
        wrong_count: z.number().int().min(0),
        correct_streak: z.number().int().min(0),
        last_source: z.enum(["practice", "exam"]),
        added_at: ts,
        last_wrong_at: ts,
        resolved_at: tsNull,
      }),
    )
    .optional()
    .default([]),
});

export type BackupFile = z.output<typeof backupSchema>;

const COUNTED = [
  "topics",
  "tags",
  "questions",
  "knowledge_items",
  "question_tags",
  "knowledge_tags",
  "question_knowledge",
  "review_states",
  "review_logs",
  "review_reset_events",
  "knowledge_review_states",
  "knowledge_review_logs",
  "study_plans",
  "job_applications",
  "job_rounds",
  "resumes",
  "resume_talks",
  "attachments",
  "interview_sessions",
  "exams",
  "exam_items",
  "wrong_book",
  "question_notes",
] as const;

export type RestoreCounts = Record<(typeof COUNTED)[number], number>;

function countsOf(b: BackupFile): RestoreCounts {
  return Object.fromEntries(COUNTED.map((k) => [k, b[k].length])) as RestoreCounts;
}

/** A backup as uploaded: the JSON document plus attachment bytes keyed by their backup id. */
export type BackupInput = { json: string; files: Map<string, Uint8Array>; digest: string };

/** HTTP 大文件入口：原始 ZIP 仅在 Worker 内读取，不在主进程缓冲整份上传。 */
export async function readBackupFile(file: string, digest: string): Promise<BackupInput | { error: string }> {
  const size = (await stat(file)).size;
  if (size > LIMITS.backupArchiveMaxBytes) return { error: "备份文件超过 600 MB。" };
  const handle = await open(file, "r");
  const head = new Uint8Array(2);
  try { await handle.read(head, 0, 2, 0); } finally { await handle.close(); }
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    if (size > LIMITS.backupMaxBytes) return { error: "JSON 备份超过 50 MB。" };
    return { json: await readFile(file, "utf8"), files: new Map(), digest };
  }
  return readBackupZip({ file }, digest);
}

/** Accepts a v2 ZIP archive or a bare JSON file (v1 or v2). */
export async function readBackupUpload(bytes: Uint8Array): Promise<BackupInput | { error: string }> {
  if (bytes.byteLength > LIMITS.backupArchiveMaxBytes) return { error: "备份文件超过 600 MB。" };
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const fileDigest = createHash("sha256").update(bytes).digest("hex");
  if (!isZip) {
    if (bytes.byteLength > LIMITS.backupMaxBytes) return { error: "JSON 备份超过 50 MB。" };
    return { json: strFromU8(bytes), files: new Map(), digest: fileDigest };
  }
  return readBackupZip(bytes, fileDigest);
}

async function readBackupZip(source: Uint8Array | { file: string }, fileDigest: string): Promise<BackupInput | { error: string }> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = await unpackArchive(source, {
      maxBytes: LIMITS.backupArchiveMaxBytes,
      maxEntries: LIMITS.backupArchiveMaxEntries,
      maxEntryBytes: LIMITS.audioMaxBytes,
      jsonMaxBytes: LIMITS.backupMaxBytes,
      pattern: "^(backup\\.json|attachments/[a-f0-9-]+\\.[a-z0-9]+)$",
    });
  } catch (error) {
    console.error("[backup] archive unpack failed", error);
    return { error: "备份压缩包无效或解压后过大。" };
  }
  const json = entries["backup.json"];
  if (!json) return { error: "压缩包中没有 backup.json，不是知拾备份。" };
  if (json.byteLength > LIMITS.backupMaxBytes) return { error: "backup.json 超过 50 MB。" };
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(entries)) {
    const m = /^attachments\/([^/.]+)(\.[a-z0-9]+)?$/i.exec(name);
    if (m) files.set(m[1], data);
  }
  return { json: strFromU8(json), files, digest: fileDigest };
}

const asInput = (raw: string | BackupInput): BackupInput =>
  typeof raw === "string" ? { json: raw, files: new Map(), digest: digest(raw) } : raw;

/** Structural validation: versions, limits, duplicate ids/names, dangling references, attachment files. */
export function validateBackup(raw: string | BackupInput): { backup: BackupFile | null; errors: string[]; warnings: string[] } {
  const input = asInput(raw);
  const warnings: string[] = [];
  if (Buffer.byteLength(input.json) > LIMITS.backupMaxBytes) return { backup: null, errors: ["备份文件超过 50 MB。"], warnings };
  let json: unknown;
  try {
    json = JSON.parse(input.json.replace(/^﻿/, ""));
  } catch {
    return { backup: null, errors: ["文件不是有效的 JSON。"], warnings };
  }
  // Unknown keys such as owner_id are stripped: ownership always comes from the signed-in user.
  const parsed = backupSchema.safeParse(json);
  if (!parsed.success) {
    return { backup: null, errors: parsed.error.issues.slice(0, 20).map((i) => `${i.path.join(".") || "文件"}：${i.message}`), warnings };
  }
  const b = parsed.data;
  const errors: string[] = [];
  const uniq = (label: string, values: string[], ci = false) => {
    const seen = new Set<string>();
    for (const v of values) {
      const k = ci ? v.trim().toLowerCase() : v;
      if (seen.has(k)) {
        errors.push(`${label}重复：${v}`);
        return;
      }
      seen.add(k);
    }
  };
  uniq("专题 ID ", b.topics.map((t) => t.id));
  uniq("专题名称", b.topics.map((t) => t.name), true);
  uniq("标签 ID ", b.tags.map((t) => t.id));
  uniq("标签名称", b.tags.map((t) => t.name), true);
  uniq("题目 ID ", b.questions.map((q) => q.id));
  uniq("external_id ", b.questions.flatMap((q) => (q.external_id ? [q.external_id] : [])));
  uniq("知识点 ID ", b.knowledge_items.map((k) => k.id));
  uniq("复习状态的题目 ", b.review_states.map((s) => s.question_id));
  uniq("自评记录 ID ", b.review_logs.map((l) => l.id));
  uniq("题目标签关联 ", b.question_tags.map((l) => `${l.question_id}/${l.tag_id}`));
  uniq("知识标签关联 ", b.knowledge_tags.map((l) => `${l.knowledge_id}/${l.tag_id}`));
  uniq("题目知识关联 ", b.question_knowledge.map((l) => `${l.question_id}/${l.knowledge_id}`));
  uniq("知识复习状态 ", b.knowledge_review_states.map((s) => s.knowledge_id));
  uniq("附件 ID ", b.attachments.map((a) => a.id));
  uniq("学习计划 ID ", b.study_plans.map((p) => p.id));
  uniq("投递 ID ", b.job_applications.map((j) => j.id));
  uniq("面试安排 ID ", b.job_rounds.map((r) => r.id));
  uniq("简历 ID ", b.resumes.map((r) => r.id));
  uniq("简历深挖 ID ", b.resume_talks.map((t) => t.id));
  uniq("面试 ID ", b.interview_sessions.map((s) => s.id));
  uniq("考试 ID ", b.exams.map((e) => e.id));
  uniq("考试题目 ", b.exam_items.map((i) => `${i.exam_id}/${i.question_id}`));
  uniq("错题本题目 ", b.wrong_book.map((w) => w.question_id));
  uniq("笔记题目 ", b.question_notes.map((n) => n.question_id));
  for (const q of b.questions) {
    const v = validateTypeData(q.type, q.options, q.answer_key);
    if (!v.ok) errors.push(`题目 ${q.id} 的${TYPE_LABEL[q.type]}数据无效：${Object.values(v.errors)[0]}`);
    else [q.options, q.answer_key] = [v.options, v.answerKey];
  }

  const topics = new Set(b.topics.map((t) => t.id));
  const tags = new Set(b.tags.map((t) => t.id));
  const questions = new Set(b.questions.map((q) => q.id));
  const knowledge = new Set(b.knowledge_items.map((k) => k.id));
  const plans = new Set(b.study_plans.map((p) => p.id));
  const attachments = new Set(b.attachments.map((a) => a.id));
  const sessions = new Set(b.interview_sessions.map((s) => s.id));
  const dangling = (label: string, ok: boolean, ref: string) => {
    if (!ok) errors.push(`${label}引用了不存在的对象：${ref}`);
  };
  for (const q of b.questions) if (q.topic_id) dangling("题目的专题", topics.has(q.topic_id), q.topic_id);
  for (const k of b.knowledge_items) if (k.topic_id) dangling("知识点的专题", topics.has(k.topic_id), k.topic_id);
  for (const l of b.question_tags) {
    dangling("题目标签", questions.has(l.question_id), l.question_id);
    dangling("题目标签", tags.has(l.tag_id), l.tag_id);
  }
  for (const l of b.knowledge_tags) {
    dangling("知识标签", knowledge.has(l.knowledge_id), l.knowledge_id);
    dangling("知识标签", tags.has(l.tag_id), l.tag_id);
  }
  for (const l of b.question_knowledge) {
    dangling("题目知识关联", questions.has(l.question_id), l.question_id);
    dangling("题目知识关联", knowledge.has(l.knowledge_id), l.knowledge_id);
  }
  for (const s of b.review_states) dangling("复习状态", questions.has(s.question_id), s.question_id);
  for (const l of b.review_logs) dangling("自评记录", questions.has(l.question_id), l.question_id);
  for (const e of b.review_reset_events) dangling("重置记录", questions.has(e.question_id), e.question_id);
  for (const s of b.knowledge_review_states) dangling("知识复习状态", knowledge.has(s.knowledge_id), s.knowledge_id);
  for (const l of b.knowledge_review_logs) dangling("知识自评记录", knowledge.has(l.knowledge_id), l.knowledge_id);
  for (const t of b.study_plan_topics) {
    dangling("学习计划专题", plans.has(t.plan_id), t.plan_id);
    dangling("学习计划专题", topics.has(t.topic_id), t.topic_id);
  }
  const jobs = new Set(b.job_applications.map((j) => j.id));
  for (const j of b.job_applications) if (j.plan_id) dangling("投递的学习计划", plans.has(j.plan_id), j.plan_id);
  for (const r of b.job_rounds) dangling("面试安排", jobs.has(r.job_id), r.job_id);
  const resumes = new Set(b.resumes.map((r) => r.id));
  for (const t of b.resume_talks) {
    if (t.resume_id) dangling("简历深挖", resumes.has(t.resume_id), t.resume_id);
    if (t.job_id) dangling("简历深挖", jobs.has(t.job_id), t.job_id);
  }
  for (const a of b.interview_answers) {
    dangling("面试回答", sessions.has(a.session_id), a.session_id);
    dangling("面试回答", questions.has(a.question_id), a.question_id);
    if (a.audio_attachment_id) dangling("面试录音", attachments.has(a.audio_attachment_id), a.audio_attachment_id);
  }

  const exams = new Set(b.exams.map((e) => e.id));
  for (const i of b.exam_items) {
    dangling("考试题目", exams.has(i.exam_id), i.exam_id);
    dangling("考试题目", questions.has(i.question_id), i.question_id);
  }
  for (const w of b.wrong_book) dangling("错题本", questions.has(w.question_id), w.question_id);
  for (const n of b.question_notes) dangling("题目笔记", questions.has(n.question_id), n.question_id);
  for (const t of b.topics) if (t.parent_id) dangling("上级专题", topics.has(t.parent_id) && t.parent_id !== t.id, t.parent_id);

  // Attachment bytes must be present, intact and of a supported type.
  for (const a of b.attachments) {
    const bytes = input.files.get(a.id);
    if (!bytes) {
      errors.push(`附件 ${a.file_name ?? a.id} 不在备份中（请使用包含附件的 ZIP 备份）`);
      continue;
    }
    if (createHash("sha256").update(bytes).digest("hex") !== a.sha256) errors.push(`附件 ${a.file_name ?? a.id} 已损坏（校验值不符）`);
    else if (!sniffMedia(bytes)) errors.push(`附件 ${a.file_name ?? a.id} 不是支持的图片或音频`);
  }
  if (b.schema_version === 1) warnings.push("这是旧版（v1）JSON 备份，不包含附件、学习计划与面试记录。");
  return { backup: errors.length ? null : b, errors: errors.slice(0, 50), warnings };
}

export async function isAccountEmpty(tx: Tx): Promise<boolean> {
  const [row] = await tx<{ n: number }[]>`
    SELECT (SELECT count(*) FROM questions WHERE ${tx.owner()}) + (SELECT count(*) FROM knowledge_items WHERE ${tx.owner()})
      + (SELECT count(*) FROM topics WHERE ${tx.owner()}) + (SELECT count(*) FROM tags WHERE ${tx.owner()})
      + (SELECT count(*) FROM review_logs WHERE ${tx.owner()}) AS n`;
  return row.n === 0;
}

export type RestoreMode = "empty" | "merge";
export type RestorePreview = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: RestoreCounts | null;
  exportedAt: string | null;
  digest: string;
  accountEmpty: boolean;
  /** Merge preview: how many backup items match existing content. */
  matches: { questions: number; knowledge: number } | null;
};

export async function previewRestore(tx: Tx, raw: string | BackupInput): Promise<RestorePreview> {
  const input = asInput(raw);
  const { backup, errors, warnings } = validateBackup(input);
  const accountEmpty = await isAccountEmpty(tx);
  let matches: RestorePreview["matches"] = null;
  if (backup && !accountEmpty) {
    const m = await findMatches(tx, backup);
    matches = { questions: m.questions.size, knowledge: m.knowledge.size };
  }
  let exportedAt: string | null = null;
  try {
    exportedAt = (JSON.parse(input.json.replace(/^﻿/, "")) as { exported_at?: string }).exported_at ?? null;
  } catch {
    /* reported by validateBackup */
  }
  return {
    ok: !!backup,
    errors,
    warnings,
    counts: backup ? countsOf(backup) : null,
    exportedAt: backup ? exportedAt : null,
    digest: input.digest,
    accountEmpty,
    matches,
  };
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

/** Bulk insert in chunks below the bind-parameter limits (PostgreSQL 65,535; SQLite 32,766). */
async function insertChunks(tx: Tx, table: string, rows: Record<string, unknown>[], size = 500) {
  if (!rows.length) return;
  const perRow = Object.keys(rows[0]).length;
  const step = Math.max(1, Math.min(size, Math.floor(30_000 / perRow)));
  for (let i = 0; i < rows.length; i += step) {
    await tx`INSERT INTO ${tx.ident(table)} ${tx.values(rows.slice(i, i + step))} ON CONFLICT DO NOTHING`;
  }
}

/** Existing content that a merge treats as "the same item" (matching rules as in CSV / Markdown import). */
async function findMatches(tx: Tx, b: BackupFile) {
  const questions = new Map<string, string>();
  const knowledge = new Map<string, string>();
  const existing = await tx<{ id: string; externalId: string | null; prompt: string }[]>`
    SELECT id, external_id, prompt FROM questions WHERE ${tx.owner()} AND deleted_at IS NULL ORDER BY created_at, id`;
  const byExt = new Map<string, string>();
  const byPrompt = new Map<string, string>();
  for (const q of existing) {
    if (q.externalId) byExt.set(q.externalId, q.id);
    const k = normalizePrompt(q.prompt);
    if (!byPrompt.has(k)) byPrompt.set(k, q.id);
  }
  for (const q of b.questions) {
    const hit = (q.external_id && byExt.get(q.external_id)) || byPrompt.get(normalizePrompt(q.prompt));
    if (hit) questions.set(q.id, hit);
  }
  const ks = await tx<{ id: string; key: string }[]>`
    SELECT id, lower(trim(title)) AS key FROM knowledge_items WHERE ${tx.owner()} AND deleted_at IS NULL ORDER BY created_at, id`;
  const byTitle = new Map<string, string>();
  for (const k of ks) if (!byTitle.has(k.key)) byTitle.set(k.key, k.id);
  for (const k of b.knowledge_items) {
    const hit = byTitle.get(k.title.trim().toLowerCase());
    if (hit) knowledge.set(k.id, hit);
  }
  return { questions, knowledge };
}

async function tableCounts(tx: Tx) {
  const out = {} as RestoreCounts;
  for (const table of COUNTED) {
    const [row] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM ${tx.ident(table)} WHERE ${tx.owner()}`;
    out[table] = row.n;
  }
  return out;
}

export type RestoreResult = {
  mode: RestoreMode;
  /** Rows added per table (equals the file's counts for an empty-account restore). */
  counts: RestoreCounts;
  merged: { questions: number; knowledge: number; overwritten: number; skipped: number };
  replayed: boolean;
};

const ATTACHMENT_REF = /\/api\/attachments\/([0-9a-zA-Z-]{1,64})/g;

/**
 * Restores a validated backup into the signed-in account in one transaction. All ids are
 * regenerated, ownership is the current user, logs lose session references. In "empty" mode the
 * account must be empty and every table must match the file exactly; in "merge" mode matching
 * questions/knowledge follow `duplicates` and keep their current learning records.
 */
export async function commitRestore(
  tx: Tx,
  ownerId: string,
  raw: string | BackupInput,
  requestId: string,
  options: { mode?: RestoreMode; duplicates?: DuplicateDecision } = {},
): Promise<RestoreResult> {
  const input = asInput(raw);
  const mode = options.mode ?? "empty";
  const duplicates = options.duplicates ?? "skip";
  const { backup, errors } = validateBackup(input);
  if (!backup) throw new ActionFailure("VALIDATION", errors[0] ?? "备份文件无效。", { errors });
  // 恢复也会新增附件，必须和普通上传共享额度锁。
  await lockAccount(tx);
  const prior = await claimImportJob(tx, ownerId, requestId, mode === "empty" ? "backup_restore" : "backup_merge", null, input.digest);
  if (prior) return { ...(prior as Omit<RestoreResult, "replayed">), replayed: true };
  if (mode === "empty" && !(await isAccountEmpty(tx))) {
    throw new ActionFailure("CONFLICT", "当前账号已有内容。请选择「合并到现有内容」，或换一个空账号恢复。");
  }
  const before = await tableCounts(tx);
  const matches =
    mode === "merge" ? await findMatches(tx, backup) : { questions: new Map<string, string>(), knowledge: new Map<string, string>() };

  const map = new Map<string, string>();
  const newId = (old: string) => {
    let v = map.get(old);
    if (!v) {
      v = randomUUID();
      map.set(old, v);
    }
    return v;
  };
  const ref = (old: string | null) => (old ? (map.get(old) ?? null) : null);
  const rewrite = (md: string) => md.replace(ATTACHMENT_REF, (whole, old: string) => (map.has(old) ? `/api/attachments/${map.get(old)}` : whole));

  // Profile: restored into an empty account; a merge keeps the current preferences.
  if (backup.profile && mode === "empty") {
    await tx`
      INSERT INTO profiles (owner_id, timezone, daily_new_limit, scheduler, scheduler_params, search_synonyms)
      VALUES (${ownerId}, ${backup.profile.timezone}, ${backup.profile.daily_new_limit}, ${backup.profile.scheduler},
        ${tx.json(backup.profile.scheduler_params)}, ${backup.profile.search_synonyms.length ? JSON.stringify(backup.profile.search_synonyms) : null})
      ON CONFLICT (owner_id) DO UPDATE SET timezone = EXCLUDED.timezone, daily_new_limit = EXCLUDED.daily_new_limit,
        scheduler = EXCLUDED.scheduler, scheduler_params = EXCLUDED.scheduler_params, search_synonyms = EXCLUDED.search_synonyms,
        updated_at = ${tx.now}, version = profiles.version + 1`;
  }

  // Topics and tags merge by name.
  const existingTopics = new Map(
    (await tx<{ id: string; key: string }[]>`SELECT id, lower(name) AS key FROM topics WHERE ${tx.owner()}`).map((t) => [t.key, t.id]),
  );
  const newTopics = backup.topics.filter((t) => {
    const hit = existingTopics.get(t.name.trim().toLowerCase());
    if (hit) map.set(t.id, hit);
    return !hit;
  });
  await insertChunks(
    tx,
    "topics",
    newTopics.map((t) => ({ id: newId(t.id), ownerId, name: t.name.trim(), color: t.color, description: t.description, sortOrder: t.sort_order, createdAt: t.created_at, updatedAt: t.updated_at })),
  );
  // Nesting of the restored topics (topics that matched an existing one keep their place).
  for (const t of newTopics) {
    const parent = ref(t.parent_id);
    if (parent && parent !== ref(t.id)) await tx`UPDATE topics SET parent_id = ${parent} WHERE ${tx.owner()} AND id = ${ref(t.id)}`;
  }
  const existingTags = new Map(
    (await tx<{ id: string; key: string }[]>`SELECT id, lower(name) AS key FROM tags WHERE ${tx.owner()}`).map((t) => [t.key, t.id]),
  );
  const newTags = backup.tags.filter((t) => {
    const hit = existingTags.get(t.name.trim().toLowerCase());
    if (hit) map.set(t.id, hit);
    return !hit;
  });
  await insertChunks(tx, "tags", newTags.map((t) => ({ id: newId(t.id), ownerId, name: t.name.trim(), color: t.color, description: t.description, createdAt: t.created_at })));

  // Attachments: identical files (same digest) are stored once per account.
  const existingFiles = new Map(
    (await tx<{ id: string; sha256: string }[]>`SELECT id, sha256 FROM attachments WHERE ${tx.owner()}`).map((a) => [a.sha256, a.id]),
  );
  let addedBytes = 0;
  const newAttachments = backup.attachments.filter((a) => {
    const hit = existingFiles.get(a.sha256);
    if (hit) map.set(a.id, hit);
    else addedBytes += input.files.get(a.id)!.byteLength;
    return !hit;
  });
  if (addedBytes && (await storageUsed(tx)) + addedBytes > attachmentQuota()) {
    throw new ActionFailure("VALIDATION", "附件空间不足，无法恢复备份中的全部附件。请先在「附件」中清理。");
  }
  for (const a of newAttachments) {
    const bytes = input.files.get(a.id)!;
    const type = sniffMedia(bytes)!;
    await tx`
      INSERT INTO attachments (id, owner_id, kind, mime, byte_size, sha256, file_name, data, created_at)
      VALUES (${newId(a.id)}, ${ownerId}, ${type.kind}, ${type.mime}, ${bytes.byteLength}, ${a.sha256}, ${a.file_name},
        ${Buffer.from(bytes)}, ${a.created_at})`;
  }

  // Something that was in the trash comes back there, with its full time to be put back.
  const trashDates = (i: { archived_at: Date | null; deleted_at?: Date | null }) =>
    i.deleted_at
      ? { deletedAt: tx.now, archivedAt: i.archived_at && i.archived_at.getTime() !== i.deleted_at.getTime() ? i.archived_at : tx.now }
      : { deletedAt: null, archivedAt: i.archived_at };

  // Questions.
  const merged = { questions: 0, knowledge: 0, overwritten: 0, skipped: 0 };
  const freshQuestions = new Set<string>();
  const existingExt = new Set(
    mode === "merge"
      ? (await tx<{ externalId: string }[]>`SELECT external_id FROM questions WHERE ${tx.owner()} AND external_id IS NOT NULL`).map(
          (r) => r.externalId,
        )
      : [],
  );
  const qRows: Record<string, unknown>[] = [];
  for (const q of backup.questions) {
    const hit = matches.questions.get(q.id);
    if (hit && duplicates !== "keep_both") {
      map.set(q.id, hit);
      merged.questions++;
      if (duplicates === "overwrite") {
        await tx`
          UPDATE questions SET title = ${q.title}, judge_cases = ${tx.json(q.judge_cases)}, prompt = ${rewrite(q.prompt)}, type = ${q.type}, options = ${jsonOrNull(tx, q.options)},
            answer_key = ${jsonOrNull(tx, q.answer_key)}, key_points_md = ${rewrite(q.key_points_md)}, answer_md = ${rewrite(q.answer_md)},
            personal_answer_md = ${rewrite(q.personal_answer_md)}, pitfalls_md = ${rewrite(q.pitfalls_md)}, difficulty = ${q.difficulty},
            topic_id = ${ref(q.topic_id)}, source_url = ${q.source_url}, source_note = ${q.source_note},
            updated_at = ${tx.now}, version = version + 1
          WHERE ${tx.owner()} AND id = ${hit}`;
        merged.overwritten++;
      } else merged.skipped++;
      continue;
    }
    freshQuestions.add(q.id);
    qRows.push({
      id: newId(q.id),
      ownerId,
      topicId: ref(q.topic_id),
      // "Keep both": a conflicting external_id is cleared, as in CSV import.
      externalId: q.external_id && existingExt.has(q.external_id) ? null : q.external_id,
      type: q.type,
      prompt: rewrite(q.prompt),
      title: q.title,
      judgeCases: tx.json(q.judge_cases),
      options: jsonOrNull(tx, q.options),
      answerKey: jsonOrNull(tx, q.answer_key),
      keyPointsMd: rewrite(q.key_points_md),
      answerMd: rewrite(q.answer_md),
      personalAnswerMd: rewrite(q.personal_answer_md),
      pitfallsMd: rewrite(q.pitfalls_md),
      difficulty: q.difficulty,
      sourceUrl: q.source_url,
      sourceNote: q.source_note,
      ...trashDates(q),
      starredAt: q.starred_at,
      createdAt: q.created_at,
      updatedAt: q.updated_at,
    });
  }
  await insertChunks(tx, "questions", qRows, 300);

  // Knowledge.
  const freshKnowledge = new Set<string>();
  const kRows: Record<string, unknown>[] = [];
  for (const k of backup.knowledge_items) {
    const hit = matches.knowledge.get(k.id);
    if (hit && duplicates !== "keep_both") {
      map.set(k.id, hit);
      merged.knowledge++;
      if (duplicates === "overwrite") {
        await tx`
          UPDATE knowledge_items SET title = ${k.title}, summary = ${rewrite(k.summary)}, body_md = ${rewrite(k.body_md)},
            topic_id = ${ref(k.topic_id)}, source_url = ${k.source_url}, source_note = ${k.source_note},
            updated_at = ${tx.now}, version = version + 1
          WHERE ${tx.owner()} AND id = ${hit}`;
        merged.overwritten++;
      } else merged.skipped++;
      continue;
    }
    freshKnowledge.add(k.id);
    kRows.push({
      id: newId(k.id),
      ownerId,
      topicId: ref(k.topic_id),
      title: k.title,
      summary: rewrite(k.summary),
      bodyMd: rewrite(k.body_md),
      sourceUrl: k.source_url,
      sourceNote: k.source_note,
      ...trashDates(k),
      starredAt: k.starred_at,
      lastViewedAt: k.last_viewed_at,
      createdAt: k.created_at,
      updatedAt: k.updated_at,
    });
  }
  await insertChunks(tx, "knowledge_items", kRows, 300);

  // Links (links that already exist are ignored).
  await insertChunks(tx, "question_tags", backup.question_tags.map((l) => ({ ownerId, questionId: ref(l.question_id), tagId: ref(l.tag_id) })));
  await insertChunks(tx, "knowledge_tags", backup.knowledge_tags.map((l) => ({ ownerId, knowledgeId: ref(l.knowledge_id), tagId: ref(l.tag_id) })));
  await insertChunks(
    tx,
    "question_knowledge",
    backup.question_knowledge.map((l) => ({ ownerId, questionId: ref(l.question_id), knowledgeId: ref(l.knowledge_id), createdAt: l.created_at })),
  );

  // Learning records only for newly created items (matched items keep their own).
  await insertChunks(
    tx,
    "review_states",
    backup.review_states
      .filter((s) => freshQuestions.has(s.question_id))
      .map((s) => ({
        questionId: ref(s.question_id),
        ownerId,
        lastRating: s.last_rating,
        familiarStreak: s.familiar_streak,
        reviewCount: s.review_count,
        lastReviewedAt: s.last_reviewed_at,
        dueAt: s.due_at,
        stability: s.stability,
        memoryDifficulty: s.memory_difficulty,
      })),
  );
  await insertChunks(
    tx,
    "review_logs",
    backup.review_logs
      .filter((l) => freshQuestions.has(l.question_id))
      .map((l) => ({
        id: randomUUID(),
        ownerId,
        questionId: ref(l.question_id),
        rating: l.rating,
        reviewedAt: l.reviewed_at,
        previousDueAt: l.previous_due_at,
        nextDueAt: l.next_due_at,
        intervalSeconds: l.interval_seconds,
        familiarStreak: l.familiar_streak,
        wasNew: l.was_new,
        algorithmVersion: l.algorithm_version,
        requestId: randomUUID(),
        sessionItemId: null,
        source: l.source,
        stability: l.stability,
        memoryDifficulty: l.memory_difficulty,
      })),
    1000,
  );
  await insertChunks(
    tx,
    "review_reset_events",
    backup.review_reset_events
      .filter((e) => freshQuestions.has(e.question_id))
      .map((e) => ({ id: randomUUID(), ownerId, questionId: ref(e.question_id), resetAt: e.reset_at, previousState: tx.json(e.previous_state ?? {}) })),
  );
  await insertChunks(
    tx,
    "knowledge_review_states",
    backup.knowledge_review_states
      .filter((s) => freshKnowledge.has(s.knowledge_id))
      .map((s) => ({
        knowledgeId: ref(s.knowledge_id),
        ownerId,
        lastRating: s.last_rating,
        familiarStreak: s.familiar_streak,
        reviewCount: s.review_count,
        lastReviewedAt: s.last_reviewed_at,
        dueAt: s.due_at,
        stability: s.stability,
        memoryDifficulty: s.memory_difficulty,
      })),
  );
  await insertChunks(
    tx,
    "knowledge_review_logs",
    backup.knowledge_review_logs
      .filter((l) => freshKnowledge.has(l.knowledge_id))
      .map((l) => ({
        id: randomUUID(),
        ownerId,
        knowledgeId: ref(l.knowledge_id),
        rating: l.rating,
        reviewedAt: l.reviewed_at,
        nextDueAt: l.next_due_at,
        intervalSeconds: l.interval_seconds,
        wasNew: l.was_new,
        algorithmVersion: l.algorithm_version,
        requestId: randomUUID(),
      })),
  );

  // Plans and finished interviews are always added.
  await insertChunks(
    tx,
    "study_plans",
    backup.study_plans.map((p) => ({
      id: newId(p.id),
      ownerId,
      name: p.name,
      targetRole: p.target_role,
      targetDate: p.target_date,
      dailyGoal: p.daily_goal,
      notes: p.notes,
      status: p.status,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    })),
  );
  await insertChunks(tx, "study_plan_topics", backup.study_plan_topics.map((t) => ({ ownerId, planId: ref(t.plan_id), topicId: ref(t.topic_id) })));
  await insertChunks(
    tx,
    "job_applications",
    backup.job_applications.map((j) => ({
      id: newId(j.id),
      ownerId,
      company: j.company,
      role: j.role,
      stage: j.stage,
      appliedOn: j.applied_on,
      link: j.link,
      place: j.place,
      salary: j.salary,
      jd: j.jd,
      notes: j.notes,
      planId: ref(j.plan_id),
      createdAt: j.created_at,
      updatedAt: j.updated_at,
    })),
  );
  const asked = new Set(backup.questions.map((q) => q.id));
  await insertChunks(
    tx,
    "job_rounds",
    backup.job_rounds.map((r) => ({
      id: newId(r.id),
      ownerId,
      jobId: ref(r.job_id),
      name: r.name,
      startsAt: r.starts_at,
      minutes: r.minutes,
      mode: r.mode,
      place: r.place,
      note: r.note,
      outcome: r.outcome,
      reviewedAt: r.reviewed_at,
      reviewNote: r.review_note,
      // Questions deleted since are left out.
      questionIds: tx.json(r.question_ids.filter((q) => asked.has(q)).map((q) => ref(q))),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  );
  await insertChunks(tx, "resumes", backup.resumes.map((r) => ({ id: newId(r.id), ownerId, name: r.name, content: r.content, projects: tx.json(r.projects), createdAt: r.created_at, updatedAt: r.updated_at })));
  await insertChunks(
    tx,
    "resume_talks",
    backup.resume_talks.map((t) => ({
      id: newId(t.id),
      ownerId,
      resumeId: ref(t.resume_id),
      jobId: ref(t.job_id),
      title: t.title,
      material: t.material,
      depth: t.depth,
      turns: tx.json(t.turns),
      // Drafts are not in a backup.
      report: t.report && tx.json({ ...t.report, draft: null }),
      status: t.status,
      createdAt: t.created_at,
      endedAt: t.ended_at,
    })),
  );
  await insertChunks(
    tx,
    "interview_sessions",
    backup.interview_sessions.map((s) => ({
      id: newId(s.id),
      ownerId,
      title: s.title,
      mode: s.mode,
      secondsPerQuestion: s.seconds_per_question,
      status: s.status,
      createdAt: s.created_at,
      endedAt: s.ended_at,
    })),
  );
  await insertChunks(
    tx,
    "interview_answers",
    backup.interview_answers.map((a) => ({
      id: randomUUID(),
      ownerId,
      sessionId: ref(a.session_id),
      questionId: ref(a.question_id),
      position: a.position,
      status: a.status,
      audioAttachmentId: ref(a.audio_attachment_id),
      transcript: a.transcript,
      durationMs: a.duration_ms,
      rating: a.rating,
      answeredAt: a.answered_at,
      ratedAt: a.rated_at,
      followups: tx.json(a.followups),
      aiFeedback: jsonOrNull(tx, a.ai_feedback),
    })),
  );

  // Finished exams are always added; the wrong-answer book only for newly created questions.
  await insertChunks(
    tx,
    "exams",
    backup.exams.map((e) => ({
      id: newId(e.id),
      ownerId,
      title: e.title,
      config: tx.json(e.config),
      durationSeconds: e.duration_seconds,
      status: e.status,
      startedAt: e.started_at,
      deadlineAt: e.deadline_at,
      submittedAt: e.submitted_at,
      autoSubmitted: e.auto_submitted,
      elapsedMs: e.elapsed_ms,
    })),
  );
  await insertChunks(
    tx,
    "exam_items",
    backup.exam_items.map((i) => ({
      id: randomUUID(),
      ownerId,
      examId: ref(i.exam_id),
      questionId: ref(i.question_id),
      position: i.position,
      optionOrder: jsonOrNull(tx, i.option_order),
      response: jsonOrNull(tx, i.response),
      flagged: i.flagged,
      isCorrect: i.is_correct,
      score: i.score,
      selfRating: i.self_rating,
      aiFeedback: jsonOrNull(tx, i.ai_feedback),
      answeredAt: i.answered_at,
    })),
  );
  const freshWrong = backup.wrong_book.filter((w) => freshQuestions.has(w.question_id));
  await insertChunks(
    tx,
    "wrong_book",
    freshWrong.map((w) => ({
      questionId: ref(w.question_id),
      ownerId,
      wrongCount: w.wrong_count,
      correctStreak: w.correct_streak,
      lastSource: w.last_source,
      addedAt: w.added_at,
      lastWrongAt: w.last_wrong_at,
      resolvedAt: w.resolved_at,
    })),
  );

  const freshNotes = backup.question_notes.filter((n) => freshQuestions.has(n.question_id));
  await insertChunks(
    tx,
    "question_notes",
    freshNotes.map((n) => ({ questionId: ref(n.question_id), ownerId, bodyMd: n.body_md, createdAt: n.created_at, updatedAt: n.updated_at })),
  );

  // Streaks and the activity heatmap follow from the restored logs.
  await rebuildActivity(tx, ownerId);

  // Verify: what was added must match what the file implies, or everything rolls back.
  const after = await tableCounts(tx);
  const added = Object.fromEntries(COUNTED.map((k) => [k, after[k] - before[k]])) as RestoreCounts;
  const expected = countsOf(backup);
  const checks: [keyof RestoreCounts, number][] =
    mode === "empty"
      ? COUNTED.map((k) => [k, expected[k]])
      : [
          ["questions", freshQuestions.size],
          ["knowledge_items", freshKnowledge.size],
          ["review_states", backup.review_states.filter((s) => freshQuestions.has(s.question_id)).length],
          ["review_logs", backup.review_logs.filter((l) => freshQuestions.has(l.question_id)).length],
          ["study_plans", backup.study_plans.length],
          ["job_applications", backup.job_applications.length],
          ["job_rounds", backup.job_rounds.length],
          ["resumes", backup.resumes.length],
          ["resume_talks", backup.resume_talks.length],
          ["attachments", newAttachments.length],
          ["interview_sessions", backup.interview_sessions.length],
          ["exams", backup.exams.length],
          ["exam_items", backup.exam_items.length],
          ["wrong_book", freshWrong.length],
          ["question_notes", freshNotes.length],
        ];
  const mismatch = checks.filter(([k, v]) => added[k] !== v);
  if (mismatch.length) {
    throw new ActionFailure("ERROR", `恢复校验失败（${mismatch.map(([k]) => k).join("、")} 数量不一致），已全部回滚。`);
  }
  const result = { mode, counts: mode === "empty" ? expected : added, merged };
  await tx`UPDATE import_jobs SET result = ${tx.json(result)} WHERE ${tx.owner()} AND request_id = ${requestId}`;
  return { ...result, replayed: false };
}
