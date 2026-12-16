/** Field limits shared by forms, imports and the server (mirrored by DB CHECK constraints). */
export const LIMITS = {
  promptMax: 10_000,
  markdownMax: 100_000,
  titleMax: 200,
  summaryMax: 300,
  topicNameMax: 50,
  tagNameMax: 30,
  tagsPerItem: 10,
  externalIdMax: 100,
  sourceUrlMax: 2000,
  sourceNoteMax: 500,
  /** A personal note on a question. */
  noteMax: 20_000,
  /** A written answer in practice (and its scratch draft). */
  answerMax: 20_000,
  /** A written answer or follow-up reply in a mock interview. */
  interviewAnswerMax: 10_000,
  linksPerItem: 50,
  csvMaxRows: 1000,
  csvMaxBytes: 5 * 1024 * 1024,
  markdownImportMaxBytes: 1024 * 1024,
  /** JSON part of a backup. */
  backupMaxBytes: 50 * 1024 * 1024,
  /** Whole backup archive (JSON + attachments). */
  // 覆盖默认 500 MB 附件、50 MB JSON 与 ZIP 元数据；导出使用同一上限。
  backupArchiveMaxBytes: 600 * 1024 * 1024,
  backupArchiveMaxEntries: 20_000,
  imageMaxBytes: 5 * 1024 * 1024,
  audioMaxBytes: 25 * 1024 * 1024,
  /** Per-account attachment storage (override with ATTACHMENT_QUOTA_MB). */
  attachmentQuotaBytes: 500 * 1024 * 1024,
  xlsxMaxBytes: 10 * 1024 * 1024,
  markdownBatchMaxFiles: 200,
  zipImportMaxBytes: 50 * 1024 * 1024,
  backupMaxQuestions: 5000,
  backupMaxKnowledge: 1000,
  backupMaxReviewLogs: 100_000,
  pageSize: 10,
  /** Page sizes a list may be viewed with (?size=). */
  pageSizes: [10, 20, 30, 50, 100] as number[],
} as const;
