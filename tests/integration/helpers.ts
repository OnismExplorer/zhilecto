import { randomUUID } from "node:crypto";
import { afterAll, beforeEach } from "vitest";
import { closeDb, withAdmin } from "@/lib/db";
import type { AnswerKey, ChoiceOption, QuestionType } from "@/lib/question-types";

/** Wipes all data in the test database (never run against anything else; see global-setup). */
export async function resetDatabase() {
  await withAdmin(async (tx) => {
    await tx`DELETE FROM ai_model_settings`;
    await tx`UPDATE system_settings SET deployment_mode='private', error_alert_at = NULL, audit_keep_create = 365, audit_keep_update = 365, audit_keep_delete = 730,
      backup_alert_hours = 48, backup_alert_at = NULL, ai_hourly_limit = 30, ai_daily_limit = NULL, maintenance = ${false}, maintenance_message = '', maintenance_at = NULL WHERE id=1`;
    await tx`DELETE FROM system_jobs`;
    // Console roles are site-wide (the two seeded ones too): each test makes the ones it needs.
    await tx`DELETE FROM admin_roles`;
    // Not tied to an account, so nothing cascades to it.
    await tx`DELETE FROM pending_signups`;
    // 每周挑战 sets are site-wide (their entries go with them).
    await tx`DELETE FROM weekly_challenges`;
    // 题解区: site-wide switch, words and records.
    await tx`UPDATE community_settings SET enabled = ${false}, link_allow = '' WHERE id = 1`;
    await tx`DELETE FROM moderation_terms`;
    await tx`DELETE FROM moderation_log`;
    if (tx.dialect === "postgres") {
      await tx`TRUNCATE users, import_jobs, login_attempts RESTART IDENTITY CASCADE`;
    } else {
      // Every user-owned row cascades from users; site-wide rows only lose their author.
      await tx`DELETE FROM users`;
      await tx`DELETE FROM invites`;
      await tx`DELETE FROM announcements`;
      await tx`DELETE FROM admin_audit_log`;
      await tx`DELETE FROM login_attempts`;
    }
  });
}

export async function createUser(label = "user"): Promise<string> {
  const id = randomUUID();
  await withAdmin((tx) => tx`INSERT INTO users (id, email, password_hash) VALUES (${id}, ${`${label}-${id.slice(0, 8)}@test.local`}, 'x')`);
  await withAdmin((tx) => tx`INSERT INTO profiles (owner_id) VALUES (${id})`, id);
  return id;
}

export function setupCleanDatabase() {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    await closeDb();
  });
}

export const QUESTION = {
  type: "essay" as QuestionType,
  options: null as ChoiceOption[] | null,
  answerKey: null as AnswerKey | null,
  prompt: "强缓存与协商缓存有什么区别？",
  keyPointsMd: "- 是否向服务器验证",
  answerMd: "完整答案",
  personalAnswerMd: "",
  pitfallsMd: "",
  topic: "计算机网络",
  tags: ["HTTP"],
  difficulty: "medium" as const,
  sourceUrl: null,
  sourceNote: null,
  externalId: null,
  knowledgeIds: [] as string[],
};

export const KNOWLEDGE = {
  title: "HTTP 缓存",
  summary: "一句话",
  bodyMd: "正文",
  topic: "计算机网络",
  tags: [] as string[],
  sourceUrl: null,
  sourceNote: null,
  questionIds: [] as string[],
};
