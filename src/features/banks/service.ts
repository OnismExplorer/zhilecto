import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withSystem, withUser, type Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action";
import { publicName } from "@/lib/public-name";
import { readAttachment } from "@/features/attachments/service";
import { ensureTags, ensureTopic } from "@/features/taxonomy/service";
import { jsonOrNull } from "@/features/questions/service";
import { keyPoints } from "@/lib/recall";
import { NO_POINTS } from "@/lib/validation/schemas";
import { defaultExplanation, QUESTION_TYPES, validateTypeData, type AnswerKey, type ChoiceOption, type QuestionType } from "@/lib/question-types";

export type BankRole = "owner" | "editor" | "viewer";

/** The signed-in user's role in a bank (null: no access). Checked explicitly for both drivers. */
export async function bankRole(tx: Tx, bankId: string): Promise<BankRole | null> {
  if (!tx.userId) return null;
  const [row] = await tx<{ role: BankRole }[]>`SELECT role FROM bank_members WHERE bank_id = ${bankId} AND user_id = ${tx.userId}`;
  return row?.role ?? null;
}

/** Whether a bank is official (curated by administrators, readable and joinable by everyone signed in). */
export async function isOfficialBank(tx: Tx, bankId: string) {
  const [row] = await tx<{ official: boolean }[]>`SELECT official FROM banks WHERE id = ${bankId}`;
  return !!row?.official;
}

/** Runs `fn` with read access to a bank through its public share token (no account needed). */
export function withShareToken<T>(token: string, userId: string | null, fn: (tx: Tx) => PromiseLike<T>) {
  const opts = { settings: { share_token: token } };
  return userId ? withUser(userId, fn, opts) : withSystem(fn, opts);
}

/**
 * Attachment referenced by a bank's questions, for members (`ref` = bank id) and share-link
 * viewers (`ref` = share token). The file is read in the context of whichever member uploaded it.
 */
export async function readSharedAttachment(ref: string, attachmentId: string, userId: string | null) {
  const isBankId = z.uuid().safeParse(ref).success;
  const marker = `%/api/attachments/${attachmentId}%`;
  const check = async (tx: Tx) => {
    const [bank] = isBankId
      ? await tx<{ id: string }[]>`
          SELECT b.id FROM banks b JOIN bank_members m ON m.bank_id = b.id AND m.user_id = ${tx.userId}
          WHERE b.id = ${ref}`
      : await tx<{ id: string }[]>`SELECT id FROM banks WHERE share_token = ${ref}`;
    if (!bank) return null;
    const [used] = await tx`
      SELECT 1 FROM bank_questions WHERE bank_id = ${bank.id} AND archived_at IS NULL
        AND (prompt || key_points_md || answer_md || pitfalls_md) LIKE ${marker}`;
    if (!used) return null;
    return tx<{ userId: string }[]>`SELECT user_id FROM bank_members WHERE bank_id = ${bank.id}`;
  };
  const members = isBankId
    ? userId
      ? await withUser(userId, check)
      : null
    : await withShareToken(ref, userId, check);
  for (const m of members ?? []) {
    const file = await withUser(m.userId, (tx) => readAttachment(tx, attachmentId));
    if (file) return file;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Banks, members and shared questions. Every function checks the caller's role explicitly
// (SQLite has no row level security); on PostgreSQL the bank policies enforce the same rules.
// ---------------------------------------------------------------------------

export const bankInput = z.object({
  name: z.string().trim().min(1, "请填写名称").max(60, "名称最多 60 字"),
  description: z.string().trim().max(1000, "简介最多 1000 字").default(""),
});

export const bankQuestionInput = z
  .object({
    type: z.enum(QUESTION_TYPES).default("essay"),
    prompt: z.string().trim().min(1, "题干不能为空").max(10_000),
    options: z.unknown().optional(),
    answerKey: z.unknown().optional(),
    keyPointsMd: z.string().max(100_000).default(""),
    answerMd: z.string().max(100_000).default(""),
    pitfallsMd: z.string().max(100_000).default(""),
    difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
    topicName: z.string().trim().max(50).default(""),
    tagNames: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  })
  .transform((d, ctx) => {
    const v = validateTypeData(d.type, d.options, d.answerKey);
    if (!v.ok) {
      for (const [path, message] of Object.entries(v.errors)) ctx.addIssue({ code: "custom", path: [path], message });
      return z.NEVER;
    }
    if (d.type === "essay" && !d.answerMd.trim()) {
      ctx.addIssue({ code: "custom", path: ["answerMd"], message: "参考答案不能为空" });
      return z.NEVER;
    }
    if (d.type === "design" && !keyPoints(d.keyPointsMd).length) {
      ctx.addIssue({ code: "custom", path: ["keyPointsMd"], message: NO_POINTS });
      return z.NEVER;
    }
    return { ...d, options: v.options, answerKey: v.answerKey, answerMd: d.answerMd.trim() ? d.answerMd : defaultExplanation(d.type, v.options, v.answerKey) };
  });
export type BankQuestionData = z.output<typeof bankQuestionInput>;

export type BankSummary = {
  id: string;
  name: string;
  description: string;
  role: BankRole;
  official: boolean;
  category: string;
  questionCount: number;
  memberCount: number;
  subscribed: boolean;
  lastSyncedAt: Date | null;
  updatesAvailable: number;
};

export type BankQuestion = BankQuestionData & { id: string; version: number; updatedAt: Date; archivedAt: Date | null; updatedByName: string | null };

const newToken = () => randomBytes(18).toString("base64url");

async function requireRole(tx: Tx, bankId: string, roles: BankRole[]): Promise<BankRole> {
  const role = await bankRole(tx, bankId);
  if (!role) throw new ActionFailure("NOT_FOUND", "题库不存在或你没有访问权限。");
  if (!roles.includes(role)) {
    throw new ActionFailure("FORBIDDEN", roles.includes("editor") ? "只有题库的编辑者可以修改题目。" : "只有题库创建者可以执行这个操作。");
  }
  return role;
}

export async function createBank(tx: Tx, ownerId: string, data: z.output<typeof bankInput>) {
  const [b] = await tx<{ id: string }[]>`
    INSERT INTO banks (owner_id, name, description, created_at, updated_at)
    VALUES (${ownerId}, ${data.name}, ${data.description}, ${tx.now}, ${tx.now}) RETURNING id`;
  await tx`INSERT INTO bank_members (bank_id, user_id, role, joined_at) VALUES (${b.id}, ${ownerId}, 'owner', ${tx.now})`;
  return b;
}

/** Questions in the bank that the subscriber's library does not have yet, or has an older version of. */
async function pendingUpdates(tx: Tx, bankId: string) {
  const [row] = await tx<{ n: number }[]>`
    SELECT count(*) AS n FROM bank_questions bq
    LEFT JOIN questions q ON ${tx.owner("q")} AND q.origin_bank_question_id = bq.id
    WHERE bq.bank_id = ${bankId} AND bq.archived_at IS NULL
      AND ((q.id IS NULL AND NOT EXISTS (SELECT 1 FROM dismissed_bank_questions d WHERE ${tx.owner("d")} AND d.bank_question_id = bq.id))
        OR (q.deleted_at IS NULL AND q.origin_version < bq.version))`;
  return row.n;
}

export async function listBanks(tx: Tx): Promise<BankSummary[]> {
  // Subscriptions whose bank was deleted (SQLite keeps them; PostgreSQL cascades).
  await tx`DELETE FROM bank_subscriptions WHERE ${tx.owner()} AND bank_id NOT IN (SELECT id FROM banks)`;
  const rows = await tx<(Omit<BankSummary, "updatesAvailable" | "subscribed"> & { isSubscribed: boolean })[]>`
    SELECT b.id, b.name, b.description, m.role, b.official, b.category,
      (SELECT count(*) FROM bank_questions bq WHERE bq.bank_id = b.id AND bq.archived_at IS NULL) AS question_count,
      (SELECT count(*) FROM bank_members mm WHERE mm.bank_id = b.id) AS member_count,
      (s.id IS NOT NULL) AS is_subscribed, s.last_synced_at
    FROM bank_members m JOIN banks b ON b.id = m.bank_id
    LEFT JOIN bank_subscriptions s ON s.bank_id = b.id AND ${tx.owner("s")}
    WHERE m.user_id = ${tx.userId}
    ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, b.updated_at DESC`;
  return Promise.all(
    rows.map(async ({ isSubscribed, ...r }) => ({ ...r, subscribed: isSubscribed, updatesAvailable: isSubscribed ? await pendingUpdates(tx, r.id) : 0 })),
  );
}

export type BankDetail = {
  id: string;
  name: string;
  description: string;
  /** null: not a member (an official bank can be read before joining it). */
  role: BankRole | null;
  official: boolean;
  category: string;
  version: number;
  shareToken: string | null;
  inviteToken: string | null;
  ownerName: string;
  members: { userId: string; name: string; role: BankRole; joinedAt: Date }[];
  subscribed: boolean;
  lastSyncedAt: Date | null;
  updatesAvailable: number;
};



export async function getBank(tx: Tx, bankId: string): Promise<BankDetail | null> {
  const role = await bankRole(tx, bankId);
  const [b] = await tx<{ id: string; name: string; description: string; version: number; shareToken: string | null; inviteToken: string | null; ownerId: string; official: boolean; category: string }[]>`
    SELECT id, name, description, version, share_token, invite_token, owner_id, official, category FROM banks WHERE id = ${bankId}`;
  if (!b || (!role && !b.official)) return null;
  // The viewers of an official bank are not listed (to each other or to anyone but its editors).
  const everyone = !b.official || role === "owner" || role === "editor";
  const members = await tx<{ userId: string; displayName: string | null; email: string; role: BankRole; joinedAt: Date }[]>`
    SELECT m.user_id, u.display_name, u.email, m.role, m.joined_at FROM bank_members m JOIN users u ON u.id = m.user_id
    WHERE m.bank_id = ${bankId} ${everyone ? tx`` : tx`AND (m.role <> 'viewer' OR m.user_id = ${tx.userId})`}
    ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, m.joined_at`;
  const [sub] = await tx<{ lastSyncedAt: Date | null }[]>`
    SELECT last_synced_at FROM bank_subscriptions WHERE ${tx.owner()} AND bank_id = ${bankId}`;
  const owner = members.find((m) => m.userId === b.ownerId);
  return {
    id: b.id,
    name: b.name,
    description: b.description,
    role,
    official: b.official,
    category: b.category,
    version: b.version,
    // Links are only shown to the owner.
    shareToken: role === "owner" ? b.shareToken : null,
    inviteToken: role === "owner" ? b.inviteToken : null,
    ownerName: owner ? publicName(owner, "创建者") : "—",
    members: members.map((m, i) => ({ userId: m.userId, name: publicName(m, `成员 ${i + 1}`), role: m.role, joinedAt: m.joinedAt })),
    subscribed: !!sub,
    lastSyncedAt: sub?.lastSyncedAt ?? null,
    updatesAvailable: sub ? await pendingUpdates(tx, bankId) : 0,
  };
}

export async function updateBank(tx: Tx, bankId: string, version: number, data: z.output<typeof bankInput>) {
  await requireRole(tx, bankId, ["owner"]);
  const res = await tx`
    UPDATE banks SET name = ${data.name}, description = ${data.description}, updated_at = ${tx.now}, version = version + 1
    WHERE id = ${bankId} AND owner_id = ${tx.userId} AND version = ${version}`;
  if (!res.count) throw new ActionFailure("CONFLICT", "题库信息已在其他地方修改，请刷新。");
}

export async function deleteBank(tx: Tx, bankId: string) {
  await requireRole(tx, bankId, ["owner"]);
  await tx`DELETE FROM banks WHERE id = ${bankId} AND owner_id = ${tx.userId}`;
}

/** Turns the public read-only link (share) or the editor invitation link (invite) on or off. */
export async function setBankLink(tx: Tx, bankId: string, kind: "share" | "invite", enabled: boolean) {
  await requireRole(tx, bankId, ["owner"]);
  const token = enabled ? newToken() : null;
  if (kind === "share") await tx`UPDATE banks SET share_token = ${token}, updated_at = ${tx.now} WHERE id = ${bankId} AND owner_id = ${tx.userId}`;
  else await tx`UPDATE banks SET invite_token = ${token}, updated_at = ${tx.now} WHERE id = ${bankId} AND owner_id = ${tx.userId}`;
  return token;
}

export async function setMemberRole(tx: Tx, bankId: string, userId: string, role: "editor" | "viewer") {
  await requireRole(tx, bankId, ["owner"]);
  await tx`UPDATE bank_members SET role = ${role} WHERE bank_id = ${bankId} AND user_id = ${userId} AND role <> 'owner'`;
}

/** The owner removes a member, or a member leaves (the owner cannot leave their own bank). */
export async function removeMember(tx: Tx, bankId: string, userId: string) {
  const role = await requireRole(tx, bankId, ["owner", "editor", "viewer"]);
  if (userId !== tx.userId && role !== "owner") throw new ActionFailure("FORBIDDEN", "只有题库创建者可以移除成员。");
  const res = await tx`DELETE FROM bank_members WHERE bank_id = ${bankId} AND user_id = ${userId} AND role <> 'owner'`;
  if (!res.count) throw new ActionFailure("CONFLICT", "无法移除题库创建者。");
  if (userId === tx.userId) await tx`DELETE FROM bank_subscriptions WHERE ${tx.owner()} AND bank_id = ${bankId}`;
}

/** Joins a bank as an editor through its invitation link. */
export async function joinByInvite(userId: string, token: string) {
  return withUser(
    userId,
    async (tx) => {
      const [b] = await tx<{ id: string; name: string }[]>`SELECT id, name FROM banks WHERE invite_token = ${token}`;
      if (!b) throw new ActionFailure("NOT_FOUND", "邀请链接无效或已被关闭。");
      const role = await bankRole(tx, b.id);
      if (!role) await tx`INSERT INTO bank_members (bank_id, user_id, role, joined_at) VALUES (${b.id}, ${userId}, 'editor', ${tx.now})`;
      else if (role === "viewer") await tx`UPDATE bank_members SET role = 'editor' WHERE bank_id = ${b.id} AND user_id = ${userId}`;
      return b;
    },
    { settings: { invite_token: token } },
  );
}

export async function peekInvite(userId: string, token: string) {
  return withUser(
    userId,
    async (tx) => {
      const [b] = await tx<{ id: string; name: string; description: string }[]>`SELECT id, name, description FROM banks WHERE invite_token = ${token}`;
      return b ? { ...b, role: await bankRole(tx, b.id) } : null;
    },
    { settings: { invite_token: token } },
  );
}

export async function listBankQuestions(tx: Tx, bankId: string, opts: { q?: string; archived?: boolean; viaShare?: boolean } = {}) {
  if (!opts.viaShare && !(await isOfficialBank(tx, bankId))) await requireRole(tx, bankId, ["owner", "editor", "viewer"]);
  const search = opts.q ? tx`AND (${tx.contains("bq.prompt", opts.q)} OR ${tx.contains("bq.answer_md", opts.q)})` : tx``;
  return tx<BankQuestion[]>`
    SELECT bq.id, bq.type, bq.prompt, bq.options, bq.answer_key, bq.key_points_md, bq.answer_md, bq.pitfalls_md, bq.difficulty, bq.topic_name, bq.tag_names,
      bq.version, bq.updated_at, bq.archived_at, COALESCE(u.display_name, u.email) AS updated_by_name
    FROM bank_questions bq LEFT JOIN users u ON u.id = bq.updated_by
    WHERE bq.bank_id = ${bankId} AND bq.archived_at ${opts.archived ? tx`IS NOT NULL` : tx`IS NULL`} ${search}
    ORDER BY bq.topic_name, bq.created_at, bq.id
    LIMIT 500`;
}

export async function saveBankQuestion(tx: Tx, bankId: string, data: BankQuestionData, existing?: { id: string; version: number }) {
  await requireRole(tx, bankId, ["owner", "editor"]);
  if (!existing) {
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO bank_questions (bank_id, type, prompt, options, answer_key, key_points_md, answer_md, pitfalls_md, difficulty, topic_name,
        tag_names, created_by, updated_by, created_at, updated_at)
      VALUES (${bankId}, ${data.type}, ${data.prompt}, ${jsonOrNull(tx, data.options)}, ${jsonOrNull(tx, data.answerKey)}, ${data.keyPointsMd}, ${data.answerMd}, ${data.pitfallsMd}, ${data.difficulty}, ${data.topicName},
        ${tx.json(data.tagNames)}, ${tx.userId}, ${tx.userId}, ${tx.now}, ${tx.now})
      RETURNING id`;
    await tx`UPDATE banks SET updated_at = ${tx.now} WHERE id = ${bankId}`;
    return row;
  }
  const res = await tx`
    UPDATE bank_questions SET type = ${data.type}, prompt = ${data.prompt}, options = ${jsonOrNull(tx, data.options)},
      answer_key = ${jsonOrNull(tx, data.answerKey)}, key_points_md = ${data.keyPointsMd}, answer_md = ${data.answerMd},
      pitfalls_md = ${data.pitfallsMd}, difficulty = ${data.difficulty}, topic_name = ${data.topicName}, tag_names = ${tx.json(data.tagNames)},
      updated_by = ${tx.userId}, updated_at = ${tx.now}, version = version + 1
    WHERE bank_id = ${bankId} AND id = ${existing.id} AND version = ${existing.version}`;
  if (!res.count) throw new ActionFailure("CONFLICT", "这道题已被其他协作者修改，请刷新后再编辑。");
  await tx`UPDATE banks SET updated_at = ${tx.now} WHERE id = ${bankId}`;
  return { id: existing.id };
}

export async function setBankQuestionArchived(tx: Tx, bankId: string, id: string, archived: boolean) {
  await requireRole(tx, bankId, ["owner", "editor"]);
  await tx`
    UPDATE bank_questions SET archived_at = ${archived ? tx.now : null}, updated_by = ${tx.userId}, updated_at = ${tx.now}, version = version + 1
    WHERE bank_id = ${bankId} AND id = ${id}`;
}

/** Copies questions from the caller's private library into the bank (content only, no learning data). */
export async function publishToBank(tx: Tx, bankId: string, questionIds: string[]) {
  await requireRole(tx, bankId, ["owner", "editor"]);
  if (!questionIds.length) return { added: 0 };
  const qs = await tx<
    { id: string; type: QuestionType; prompt: string; options: ChoiceOption[] | null; answerKey: AnswerKey | null; keyPointsMd: string; answerMd: string; pitfallsMd: string; difficulty: string; topicName: string | null }[]
  >`
    SELECT q.id, q.type, q.prompt, q.options, q.answer_key, q.key_points_md, q.answer_md, q.pitfalls_md, q.difficulty, t.name AS topic_name
    FROM questions q LEFT JOIN topics t ON t.id = q.topic_id
    WHERE ${tx.owner("q")} AND q.id IN ${tx.in(questionIds)}`;
  const tags = await tx<{ questionId: string; name: string }[]>`
    SELECT qt.question_id, tg.name FROM question_tags qt JOIN tags tg ON tg.id = qt.tag_id
    WHERE ${tx.owner("qt")} AND qt.question_id IN ${tx.in(questionIds)}`;
  for (const q of qs) {
    await saveBankQuestion(tx, bankId, {
      type: q.type,
      options: q.options,
      answerKey: q.answerKey,
      prompt: q.prompt,
      keyPointsMd: q.keyPointsMd,
      answerMd: q.answerMd,
      pitfallsMd: q.pitfallsMd,
      difficulty: q.difficulty as BankQuestionData["difficulty"],
      topicName: q.topicName ?? "",
      tagNames: tags.filter((t) => t.questionId === q.id).map((t) => t.name).slice(0, 10),
    });
  }
  return { added: qs.length };
}

// ---------------------------------------------------------------------------
// Public read-only view and subscriptions
// ---------------------------------------------------------------------------

export async function getSharedBank(token: string, userId: string | null) {
  return withShareToken(token, userId, async (tx) => {
    const [b] = await tx<{ id: string; name: string; description: string; ownerId: string }[]>`
      SELECT id, name, description, owner_id FROM banks WHERE share_token = ${token}`;
    if (!b) return null;
    const [owner] = await tx<{ displayName: string | null; email: string }[]>`SELECT display_name, email FROM users WHERE id = ${b.ownerId}`;
    const questions = await listBankQuestions(tx, b.id, { viaShare: true });
    const role = userId ? await bankRole(tx, b.id) : null;
    const [sub] = userId ? await tx`SELECT 1 FROM bank_subscriptions WHERE ${tx.owner()} AND bank_id = ${b.id}` : [];
    return { id: b.id, name: b.name, description: b.description, ownerName: owner ? publicName(owner, "创建者") : "—", questions, role, subscribed: !!sub };
  });
}

export type SyncSummary = { created: number; updated: number; conflicts: number; unchanged: number; upstreamArchived: number };

/**
 * Brings the subscriber's private copies up to date: new bank questions are copied in, updated
 * ones are refreshed when the local copy was not edited since the last sync, locally edited
 * copies are left alone (counted as conflicts) unless `overwriteLocal` is set. Review progress
 * on the local copies is never touched; questions removed upstream stay in the library.
 */
export async function syncSubscription(tx: Tx, ownerId: string, bankId: string, overwriteLocal = false): Promise<SyncSummary> {
  await requireRole(tx, bankId, ["owner", "editor", "viewer"]);
  const [sub] = await tx`SELECT 1 FROM bank_subscriptions WHERE ${tx.owner()} AND bank_id = ${bankId}`;
  if (!sub) throw new ActionFailure("CONFLICT", "尚未订阅这个题库。");
  const upstream = await tx<(BankQuestion & { archivedAt: Date | null })[]>`
    SELECT id, type, prompt, options, answer_key, key_points_md, answer_md, pitfalls_md, difficulty, topic_name, tag_names, version, archived_at
    FROM bank_questions WHERE bank_id = ${bankId}`;
  const local = upstream.length
    ? await tx<{ id: string; origin: string; originVersion: number; originLocalVersion: number; version: number; deletedAt: Date | null }[]>`
        SELECT id, origin_bank_question_id AS origin, origin_version, origin_local_version, version, deleted_at FROM questions
        WHERE ${tx.owner()} AND origin_bank_question_id IN ${tx.in(upstream.map((u) => u.id))}`
    : [];
  const byOrigin = new Map(local.map((l) => [l.origin, l]));
  const dismissed = new Set((await tx<{ id: string }[]>`SELECT bank_question_id AS id FROM dismissed_bank_questions WHERE ${tx.owner()}`).map((d) => d.id));
  const out: SyncSummary = { created: 0, updated: 0, conflicts: 0, unchanged: 0, upstreamArchived: 0 };
  for (const bq of upstream) {
    const mine = byOrigin.get(bq.id);
    if (bq.archivedAt) {
      if (mine) out.upstreamArchived++;
      continue;
    }
    // Deleted from the library: left alone until it is put back (or the bank subscribed to anew).
    if (mine ? mine.deletedAt : dismissed.has(bq.id)) {
      out.unchanged++;
      continue;
    }
    const topicId = await ensureTopic(tx, ownerId, bq.topicName);
    if (!mine) {
      const [q] = await tx<{ id: string }[]>`
        INSERT INTO questions (owner_id, topic_id, type, prompt, options, answer_key, key_points_md, answer_md, pitfalls_md, difficulty,
          source_note, origin_bank_question_id, origin_version, origin_local_version, created_at, updated_at)
        VALUES (${ownerId}, ${topicId}, ${bq.type}, ${bq.prompt}, ${jsonOrNull(tx, bq.options)}, ${jsonOrNull(tx, bq.answerKey)}, ${bq.keyPointsMd}, ${bq.answerMd}, ${bq.pitfallsMd}, ${bq.difficulty}, '来自订阅的共享题库',
          ${bq.id}, ${bq.version}, 1, ${tx.now}, ${tx.now})
        RETURNING id`;
      const tagIds = await ensureTags(tx, ownerId, bq.tagNames);
      if (tagIds.length) await tx`INSERT INTO question_tags ${tx.values(tagIds.map((tagId) => ({ ownerId, questionId: q.id, tagId })))}`;
      out.created++;
      continue;
    }
    if (mine.originVersion >= bq.version) {
      out.unchanged++;
      continue;
    }
    const editedLocally = mine.version !== mine.originLocalVersion;
    if (editedLocally && !overwriteLocal) {
      out.conflicts++;
      continue;
    }
    await tx`
      UPDATE questions SET type = ${bq.type}, prompt = ${bq.prompt}, options = ${jsonOrNull(tx, bq.options)},
        answer_key = ${jsonOrNull(tx, bq.answerKey)}, key_points_md = ${bq.keyPointsMd}, answer_md = ${bq.answerMd}, pitfalls_md = ${bq.pitfallsMd},
        difficulty = ${bq.difficulty}, topic_id = COALESCE(${topicId}, topic_id), origin_version = ${bq.version},
        origin_local_version = version + 1, updated_at = ${tx.now}, version = version + 1
      WHERE ${tx.owner()} AND id = ${mine.id}`;
    out.updated++;
  }
  await tx`UPDATE bank_subscriptions SET last_synced_at = ${tx.now} WHERE ${tx.owner()} AND bank_id = ${bankId}`;
  return out;
}

/** Subscribes through membership or the public share link (joining as a viewer), then syncs. */
export async function subscribe(userId: string, ref: { bankId: string } | { token: string }) {
  const run = async (tx: Tx) => {
    const [b] = "token" in ref
      ? await tx<{ id: string }[]>`SELECT id FROM banks WHERE share_token = ${ref.token}`
      : await tx<{ id: string }[]>`
          SELECT b.id FROM banks b WHERE b.id = ${ref.bankId}
            AND (b.official OR EXISTS (SELECT 1 FROM bank_members m WHERE m.bank_id = b.id AND m.user_id = ${userId}))`;
    if (!b) throw new ActionFailure("NOT_FOUND", "题库不存在或已停止分享。");
    if (!(await bankRole(tx, b.id))) await tx`INSERT INTO bank_members (bank_id, user_id, role, joined_at) VALUES (${b.id}, ${userId}, 'viewer', ${tx.now})`;
    // Subscribing (not syncing) asks for the whole bank, also what was once deleted for good.
    const [already] = await tx`SELECT 1 FROM bank_subscriptions WHERE ${tx.owner()} AND bank_id = ${b.id}`;
    if (!already) await tx`DELETE FROM dismissed_bank_questions WHERE ${tx.owner()} AND bank_question_id IN (SELECT id FROM bank_questions WHERE bank_id = ${b.id})`;
    await tx`
      INSERT INTO bank_subscriptions (owner_id, bank_id, created_at) VALUES (${userId}, ${b.id}, ${tx.now})
      ON CONFLICT (owner_id, bank_id) DO NOTHING`;
    return { bankId: b.id, ...(await syncSubscription(tx, userId, b.id)) };
  };
  return "token" in ref ? withUser(userId, run, { settings: { share_token: ref.token } }) : withUser(userId, run);
}

/** Stops syncing. Copies already in the library stay; a viewer also leaves the bank. */
export async function unsubscribe(tx: Tx, bankId: string) {
  await tx`DELETE FROM bank_subscriptions WHERE ${tx.owner()} AND bank_id = ${bankId}`;
  if ((await bankRole(tx, bankId)) === "viewer") await tx`DELETE FROM bank_members WHERE bank_id = ${bankId} AND user_id = ${tx.userId}`;
}

/** Everyone who should see a bank change live (members of the bank). */
export async function bankMemberIds(tx: Tx, bankId: string) {
  return (await tx<{ userId: string }[]>`SELECT user_id FROM bank_members WHERE bank_id = ${bankId}`).map((m) => m.userId);
}

// ---------------------------------------------------------------------------
// Official banks: curated by administrators, listed in the catalogue and the first-run setup
// ---------------------------------------------------------------------------

export type OfficialBank = {
  id: string;
  name: string;
  description: string;
  category: string;
  questionCount: number;
  joined: boolean;
  updatedAt: Date;
};

export async function listOfficialBanks(tx: Tx): Promise<OfficialBank[]> {
  const rows = await tx<(Omit<OfficialBank, "joined"> & { isJoined: boolean })[]>`
    SELECT b.id, b.name, b.description, b.category, b.updated_at,
      (SELECT count(*) FROM bank_questions bq WHERE bq.bank_id = b.id AND bq.archived_at IS NULL) AS question_count,
      EXISTS (SELECT 1 FROM bank_subscriptions s WHERE s.bank_id = b.id AND ${tx.owner("s")}) AS is_joined
    FROM banks b WHERE b.official
    ORDER BY b.category, b.name`;
  return rows.map(({ isJoined, ...b }) => ({ ...b, joined: isJoined }));
}

export const officialInput = z.object({
  official: z.boolean(),
  category: z.string().trim().max(20, "方向最多 20 字").default(""),
});

/**
 * Makes a bank official or ordinary again (its owner, who must be an administrator: the caller
 * checks that with the schema-owner connection; PostgreSQL enforces it again with a trigger).
 */
export async function setBankOfficial(tx: Tx, bankId: string, data: z.output<typeof officialInput>) {
  await requireRole(tx, bankId, ["owner"]);
  if (data.official && !data.category) throw new ActionFailure("VALIDATION", "请填写方向，例如 前端 / 后端 / 计算机基础。", { fieldErrors: { category: "请填写方向" } });
  await tx`
    UPDATE banks SET official = ${data.official}, category = ${data.category}, updated_at = ${tx.now}
    WHERE id = ${bankId} AND owner_id = ${tx.userId}`;
}

/**
 * Keeps the caller's copies of the official banks they joined up to date without a click: any
 * bank changed since the last sync is synced (copies edited locally are left alone, as always).
 * Cheap when nothing changed (one query).
 */
export async function autoSyncOfficial(tx: Tx, userId: string) {
  const stale = await tx<{ bankId: string }[]>`
    SELECT s.bank_id FROM bank_subscriptions s JOIN banks b ON b.id = s.bank_id
    WHERE ${tx.owner("s")} AND b.official AND (s.last_synced_at IS NULL OR b.updated_at > s.last_synced_at)`;
  let created = 0;
  let updated = 0;
  for (const { bankId } of stale) {
    const r = await syncSubscription(tx, userId, bankId);
    created += r.created;
    updated += r.updated;
  }
  return { created, updated };
}
