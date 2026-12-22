import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import { ActionFailure } from "@/lib/action-failure";
import { publicName } from "@/lib/public-name";
import { blockMessage, CATEGORIES, compileTerms, DEFAULT_LINK_ALLOW, isCategory, moderate, type Category, type ModerationAction, type Verdict } from "@/lib/moderation";
import { recordAttempt } from "@/features/wrongbook/service";
import { notify } from "@/features/notifications/service";
import { requireAdminActor } from "@/features/admin/actor";
import { audit } from "@/features/admin/audit";

/**
 * 题解区: write-ups of how to solve an official bank's question, shared by the people who studied
 * it. Borrowed: Codewars/Exercism (you see others' solutions once you have done the question, or
 * by giving it up), grouping of identical code, two kinds of praise instead of one vote count.
 * Avoided: Q&A threads (none), a single upvote leaderboard, newcomers' first post going out
 * unreviewed, contact details and outside links.
 *
 * Every text goes through src/lib/moderation before it is stored: refused (block), held for an
 * administrator (review, and everyone's first post), or published with abuse masked. Reports hide
 * a post after REPORT_HIDE of them until an administrator decides. Everything handled is logged.
 *
 * Off until an administrator turns it on (comment services need real-name verification, the
 * security assessment and filing first — see the console page).
 */

export const REPORT_HIDE = 3;
const DAILY_POSTS = 10;
/** Refusals within an hour before the form stops accepting (probing the filter). */
const HOURLY_REFUSALS = 10;

export const solutionInput = z.object({
  bodyMd: z.string().trim().min(10, "至少写 10 个字，讲讲思路").max(5000, "最多 5000 字"),
  code: z.string().max(20000, "代码最多 20000 字").default(""),
  language: z.string().max(20).default(""),
  anonymous: z.boolean().default(true),
  aiAssisted: z.boolean().default(false),
});

export type PostStatus = "pending" | "published" | "hidden" | "rejected";

export type SolutionPost = {
  id: string;
  author: string;
  bodyMd: string;
  code: string;
  language: string;
  aiAssisted: boolean;
  anonymous: boolean;
  clear: number;
  clever: number;
  voted: { clear: boolean; clever: boolean };
  mine: boolean;
  status: PostStatus;
  reviewNote: string;
  /** Other published posts with the same code (shown once). */
  sameCode: number;
  createdAt: Date;
};

export type SolutionsView = {
  enabled: boolean;
  unlocked: boolean;
  coding: boolean;
  /** Published posts, also counted while locked. */
  count: number;
  posts: SolutionPost[];
  mine: SolutionPost | null;
};

export type SolutionSort = "clear" | "clever" | "new";

// ---------------------------------------------------------------------------
// Settings and words
// ---------------------------------------------------------------------------

export async function communitySettings(tx: Tx) {
  const [s] = await tx<{ enabled: boolean; linkAllow: string }[]>`SELECT enabled, link_allow FROM community_settings WHERE id = 1`;
  return {
    enabled: Boolean(s?.enabled),
    linkAllow: (s?.linkAllow ?? "")
      .split(/[\s,，]+/)
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
  };
}

async function moderator(tx: Tx) {
  const rows = await tx<{ term: string; category: string; action: ModerationAction }[]>`SELECT term, category, action FROM moderation_terms`;
  const terms = compileTerms(rows.map((r) => ({ term: r.term, category: isCategory(r.category) ? r.category : "other", action: r.action })));
  const { linkAllow } = await communitySettings(tx);
  const allow = [...DEFAULT_LINK_ALLOW, ...linkAllow];
  return (input: { text: string; code?: string }) => moderate(input, terms, allow);
}

async function log(tx: Tx, e: { userId: string | null; targetId?: string | null; event: string; verdict?: Verdict; excerpt?: string }) {
  const hits = e.verdict?.hits ?? [];
  await tx`
    INSERT INTO moderation_log (id, user_id, target_id, event, categories, terms, excerpt, created_at)
    VALUES (${randomUUID()}, ${e.userId}, ${e.targetId ?? null}, ${e.event}, ${[...new Set(hits.map((h) => h.category))].join(",").slice(0, 200)},
      ${[...new Set(hits.map((h) => h.term))].join("、").slice(0, 500)}, ${(e.excerpt ?? "").slice(0, 300)}, ${tx.now})`;
}

// ---------------------------------------------------------------------------
// What a learner sees
// ---------------------------------------------------------------------------

type Context = { questionId: string; bankQuestionId: string; coding: boolean };

/** A question of the learner's library that came from an official bank (the only ones with 题解). */
async function context(tx: Tx, questionId: string): Promise<Context | null> {
  const [q] = await tx<{ id: string; origin: string | null; type: string }[]>`
    SELECT q.id, q.origin_bank_question_id AS origin, q.type FROM questions q WHERE ${tx.owner("q")} AND q.id = ${questionId}`;
  if (!q?.origin) return null;
  const [official] = await tx`SELECT 1 FROM bank_questions bq JOIN banks b ON b.id = bq.bank_id WHERE bq.id = ${q.origin} AND b.official`;
  return official ? { questionId: q.id, bankQuestionId: q.origin, coding: q.type === "coding" } : null;
}

/** Done the question (coding: accepted once), or gave it up to look: then others' solutions show. */
async function isUnlocked(tx: Tx, c: Context) {
  if (c.coding) {
    const [ac] = await tx`SELECT 1 FROM code_submissions WHERE ${tx.owner()} AND question_id = ${c.questionId} AND verdict = 'AC'`;
    if (ac) return true;
  } else {
    const [seen] = await tx`SELECT 1 FROM review_states WHERE ${tx.owner()} AND question_id = ${c.questionId} AND last_reviewed_at IS NOT NULL`;
    if (seen) return true;
    const [answered] = await tx`
      SELECT 1 FROM exam_items i JOIN exams e ON e.id = i.exam_id
      WHERE ${tx.owner("i")} AND i.question_id = ${c.questionId} AND e.status = 'submitted' AND i.response IS NOT NULL`;
    if (answered) return true;
  }
  const [gaveUp] = await tx`SELECT 1 FROM wrong_book WHERE ${tx.owner()} AND question_id = ${c.questionId}`;
  return !!gaveUp;
}

const authorName = (r: { anonymous: boolean; displayName: string | null; email: string }) =>
  r.anonymous ? "匿名用户" : publicName(r, "匿名用户");

type PostRow = {
  id: string;
  authorId: string;
  bodyMd: string;
  code: string;
  language: string;
  codeKey: string;
  anonymous: boolean;
  aiAssisted: boolean;
  status: PostStatus;
  reviewNote: string;
  clearVotes: number;
  cleverVotes: number;
  createdAt: Date;
  displayName: string | null;
  email: string;
};

export async function solutionsView(userId: string, questionId: string, sort: SolutionSort = "clear"): Promise<SolutionsView | null> {
  return withUser(
    userId,
    async (tx) => {
      const c = await context(tx, questionId);
      if (!c) return null;
      const { enabled } = await communitySettings(tx);
      const unlocked = await isUnlocked(tx, c);
      const rows = await tx<PostRow[]>`
        SELECT p.id, p.author_id, p.body_md, p.code, p.language, p.code_key, p.anonymous, p.ai_assisted, p.status, p.review_note,
          p.clear_votes, p.clever_votes, p.created_at, u.display_name, u.email
        FROM solution_posts p JOIN users u ON u.id = p.author_id
        WHERE p.bank_question_id = ${c.bankQuestionId} AND (p.status = 'published' OR p.author_id = ${userId})`;
      const votes = await tx<{ postId: string; kind: "clear" | "clever" }[]>`
        SELECT v.post_id, v.kind FROM solution_votes v JOIN solution_posts p ON p.id = v.post_id
        WHERE v.user_id = ${userId} AND p.bank_question_id = ${c.bankQuestionId}`;
      const view = (r: PostRow, sameCode = 0): SolutionPost => ({
        id: r.id,
        author: r.authorId === userId ? "我" : authorName({ ...r, anonymous: Boolean(r.anonymous) }),
        bodyMd: r.bodyMd,
        code: r.code,
        language: r.language,
        aiAssisted: Boolean(r.aiAssisted),
        anonymous: Boolean(r.anonymous),
        clear: Number(r.clearVotes),
        clever: Number(r.cleverVotes),
        voted: { clear: votes.some((v) => v.postId === r.id && v.kind === "clear"), clever: votes.some((v) => v.postId === r.id && v.kind === "clever") },
        mine: r.authorId === userId,
        status: r.status,
        reviewNote: r.reviewNote,
        sameCode,
        createdAt: new Date(r.createdAt),
      });
      const published = rows.filter((r) => r.status === "published");
      const score = (r: PostRow) => (sort === "clever" ? Number(r.cleverVotes) : Number(r.clearVotes));
      published.sort((a, b) => (sort === "new" ? 0 : score(b) - score(a)) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      // The same code appears once (the best-rated write-up of it), with how many others wrote it.
      const groups = new Map<string, number>();
      for (const r of published) if (r.codeKey) groups.set(r.codeKey, (groups.get(r.codeKey) ?? 0) + 1);
      const shown = new Set<string>();
      const posts: SolutionPost[] = [];
      for (const r of published) {
        if (r.authorId === userId) continue;
        if (r.codeKey) {
          if (shown.has(r.codeKey)) continue;
          shown.add(r.codeKey);
        }
        posts.push(view(r, r.codeKey ? groups.get(r.codeKey)! - 1 : 0));
      }
      const own = rows.find((r) => r.authorId === userId);
      return { enabled, unlocked, coding: c.coding, count: published.length, posts: unlocked ? posts : [], mine: own ? view(own) : null };
    },
    { readOnly: true },
  );
}

/** 先看题解: the question is marked as not known (it joins the 错题本), and the solutions open. */
export async function giveUpForSolutions(userId: string, questionId: string) {
  await withUser(userId, async (tx) => {
    const c = await context(tx, questionId);
    if (!c) throw new ActionFailure("NOT_FOUND", "这道题没有题解区。");
    if (!(await isUnlocked(tx, c))) await recordAttempt(tx, userId, questionId, "wrong", "practice");
  });
}

/** Same code whatever the spacing (comments stay: they are part of what was written). */
const codeKey = (code: string, language: string) =>
  code.trim() ? createHash("sha256").update(`${language}\n${code.replace(/\s+/g, "")}`).digest("hex") : "";

/**
 * Publishes (or updates) the learner's write-up for the question: refused when the moderation
 * blocks it (logged, with the kinds of problem told to the author), held when it asks for review
 * or it is the author's first post, else published with abuse masked.
 */
export async function submitSolution(userId: string, questionId: string, raw: unknown): Promise<{ status: PostStatus; masked: boolean }> {
  const input = solutionInput.parse(raw);
  const checked = await withUser(
    userId,
    async (tx) => {
      const { enabled } = await communitySettings(tx);
      if (!enabled) throw new ActionFailure("FORBIDDEN", "题解区还没有开放。");
      const c = await context(tx, questionId);
      if (!c) throw new ActionFailure("NOT_FOUND", "这道题没有题解区。");
      if (!(await isUnlocked(tx, c))) throw new ActionFailure("FORBIDDEN", c.coding ? "先通过这道题，再来分享题解。" : "先做过这道题，再来分享题解。");
      const since = new Date(tx.now.getTime() - 86400_000);
      const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM solution_posts WHERE author_id = ${userId} AND updated_at >= ${since}`;
      if (Number(n) >= DAILY_POSTS) throw new ActionFailure("LIMIT", `每天最多发布或修改 ${DAILY_POSTS} 篇题解，明天再来。`);
      const [{ r }] = await tx<{ r: number }[]>`
        SELECT count(*) AS r FROM moderation_log WHERE user_id = ${userId} AND event = 'blocked' AND created_at >= ${new Date(tx.now.getTime() - 3600_000)}`;
      if (Number(r) >= HOURLY_REFUSALS) throw new ActionFailure("LIMIT", "提交被拒绝的次数太多，请一小时后再试。");
      return { c, verdict: (await moderator(tx))({ text: input.bodyMd, code: input.code }) };
    },
    { readOnly: true },
  );
  const { c, verdict } = checked;
  if (verdict.verdict === "block") {
    // Recorded in its own transaction: the refusal itself is what must be kept.
    await withUser(userId, (tx) => log(tx, { userId, event: "blocked", verdict, excerpt: `${input.bodyMd}\n${input.code}` }));
    throw new ActionFailure("VALIDATION", blockMessage(verdict), { fieldErrors: { bodyMd: "包含不允许发布的内容" } });
  }
  return withUser(userId, async (tx) => {
    const [existing] = await tx<{ id: string; status: PostStatus }[]>`
      SELECT id, status FROM solution_posts WHERE bank_question_id = ${c.bankQuestionId} AND author_id = ${userId}`;
    const [{ n: before }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM solution_posts WHERE author_id = ${userId} AND status = 'published'`;
    // 先审后发: anyone's first post, words held for review, and changes to a post taken down.
    const held = verdict.verdict === "review" || Number(before) === 0 || existing?.status === "hidden" || existing?.status === "rejected";
    const status: PostStatus = held ? "pending" : "published";
    const key = codeKey(verdict.code, input.language);
    const id = existing?.id ?? randomUUID();
    if (existing) {
      await tx`
        UPDATE solution_posts SET body_md = ${verdict.text}, code = ${verdict.code}, language = ${input.language}, code_key = ${key},
          anonymous = ${input.anonymous}, ai_assisted = ${input.aiAssisted}, status = ${status}, review_note = '', updated_at = ${tx.now}
        WHERE id = ${id}`;
    } else {
      await tx`
        INSERT INTO solution_posts (id, bank_question_id, author_id, body_md, code, language, code_key, anonymous, ai_assisted, status, created_at, updated_at)
        VALUES (${id}, ${c.bankQuestionId}, ${userId}, ${verdict.text}, ${verdict.code}, ${input.language}, ${key}, ${input.anonymous}, ${input.aiAssisted}, ${status}, ${tx.now}, ${tx.now})`;
    }
    await log(tx, { userId, targetId: id, event: status, verdict, excerpt: verdict.hits.length ? verdict.text : "" });
    return { status, masked: verdict.hits.some((h) => h.action === "mask") };
  });
}

export async function deleteSolution(userId: string, postId: string) {
  await withUser(userId, async (tx) => {
    const res = await tx`DELETE FROM solution_posts WHERE id = ${postId} AND author_id = ${userId}`;
    if (!res.count) throw new ActionFailure("NOT_FOUND", "题解不存在。");
    await log(tx, { userId, targetId: postId, event: "deleted" });
  });
}

/** A published post of a question the learner has unlocked (votes and reports need both). */
async function visiblePost(tx: Tx, userId: string, postId: string) {
  const [p] = await tx<{ id: string; authorId: string; bankQuestionId: string; status: PostStatus }[]>`
    SELECT id, author_id, bank_question_id, status FROM solution_posts WHERE id = ${postId}`;
  if (!p || p.status !== "published") throw new ActionFailure("NOT_FOUND", "题解不存在或已被隐藏。");
  const [q] = await tx<{ id: string }[]>`SELECT id FROM questions WHERE ${tx.owner()} AND origin_bank_question_id = ${p.bankQuestionId}`;
  const c = q ? await context(tx, q.id) : null;
  if (!c || !(await isUnlocked(tx, c))) throw new ActionFailure("FORBIDDEN", "先做过这道题，才能评价它的题解。");
  return p;
}

export async function voteSolution(userId: string, postId: string, kind: "clear" | "clever", on: boolean) {
  return withUser(userId, async (tx) => {
    const p = await visiblePost(tx, userId, postId);
    if (p.authorId === userId) throw new ActionFailure("VALIDATION", "不能给自己的题解投票。");
    if (on) await tx`INSERT INTO solution_votes (post_id, user_id, kind, created_at) VALUES (${postId}, ${userId}, ${kind}, ${tx.now}) ON CONFLICT (post_id, user_id, kind) DO NOTHING`;
    else await tx`DELETE FROM solution_votes WHERE post_id = ${postId} AND user_id = ${userId} AND kind = ${kind}`;
    await tx`
      UPDATE solution_posts SET
        clear_votes = (SELECT count(*) FROM solution_votes WHERE post_id = ${postId} AND kind = 'clear'),
        clever_votes = (SELECT count(*) FROM solution_votes WHERE post_id = ${postId} AND kind = 'clever')
      WHERE id = ${postId}`;
  });
}

export const REPORT_REASONS = ["违法违规", "色情低俗", "广告引流", "辱骂攻击", "抄袭或错误", "其他"] as const;

/** A report; after REPORT_HIDE of them the post is hidden until an administrator looks at it. */
export async function reportSolution(userId: string, postId: string, reason: string) {
  return withUser(userId, async (tx) => {
    const p = await visiblePost(tx, userId, postId);
    if (p.authorId === userId) throw new ActionFailure("VALIDATION", "不能举报自己的题解。");
    const added = await tx`
      INSERT INTO solution_reports (post_id, user_id, reason, created_at) VALUES (${postId}, ${userId}, ${reason.slice(0, 200)}, ${tx.now})
      ON CONFLICT (post_id, user_id) DO NOTHING`;
    if (!added.count) return { hidden: false };
    await tx`UPDATE solution_posts SET report_count = report_count + 1 WHERE id = ${postId}`;
    const [{ reportCount }] = await tx<{ reportCount: number }[]>`SELECT report_count FROM solution_posts WHERE id = ${postId}`;
    const hide = Number(reportCount) >= REPORT_HIDE;
    if (hide) await tx`UPDATE solution_posts SET status = 'hidden', review_note = '被多人举报，等待复核' WHERE id = ${postId} AND status = 'published'`;
    await log(tx, { userId, targetId: postId, event: hide ? "hidden" : "reported", excerpt: reason });
    return { hidden: hide };
  });
}

// ---------------------------------------------------------------------------
// The console (社区审核)
// ---------------------------------------------------------------------------

export type QueueItem = {
  id: string;
  status: PostStatus;
  reviewNote: string;
  authorEmail: string;
  anonymous: boolean;
  aiAssisted: boolean;
  bodyMd: string;
  code: string;
  language: string;
  question: string;
  reports: { reason: string; createdAt: Date }[];
  updatedAt: Date;
};

/**
 * What waits for an administrator: held posts, posts hidden by reports, and published posts with
 * reports not yet handled (one report does not hide a post, but must still reach someone).
 */
const NEEDS_REVIEW = "status = 'pending' OR (status IN ('hidden', 'published') AND report_count > 0)";

/** Held posts, posts hidden by reports and reported public posts, oldest first. */
export async function moderationQueue(admin: Tx, adminId: string): Promise<QueueItem[]> {
  await requireAdminActor(admin, adminId, "community.moderate");
  const rows = await admin<(Omit<QueueItem, "reports"> & { prompt: string })[]>`
    SELECT p.id, p.status, p.review_note, u.email AS author_email, p.anonymous, p.ai_assisted, p.body_md, p.code, p.language, p.updated_at, bq.prompt
    FROM solution_posts p JOIN users u ON u.id = p.author_id JOIN bank_questions bq ON bq.id = p.bank_question_id
    WHERE p.status = 'pending' OR (p.status IN ('hidden', 'published') AND p.report_count > 0)
    ORDER BY p.updated_at LIMIT 100`;
  const reports = rows.length
    ? await admin<{ postId: string; reason: string; createdAt: Date }[]>`
        SELECT post_id, reason, created_at FROM solution_reports WHERE post_id IN ${admin.in(rows.map((r) => r.id))} ORDER BY created_at`
    : [];
  return rows.map(({ prompt, ...r }) => ({
    ...r,
    anonymous: Boolean(r.anonymous),
    aiAssisted: Boolean(r.aiAssisted),
    question: prompt.slice(0, 120),
    reports: reports.filter((x) => x.postId === r.id).map(({ reason, createdAt }) => ({ reason, createdAt })),
  }));
}

export async function queueCount(admin: Tx) {
  const [row] = await admin<{ n: number }[]>`SELECT count(*) AS n FROM solution_posts WHERE ${admin.raw(NEEDS_REVIEW)}`;
  return Number(row.n);
}

/**
 * Publish, or take down with a reason the author is told. A post that stays up loses its reports;
 * one that was public all along (reported, not hidden) is simply kept, without telling the author
 * it was "published".
 */
export async function decideSolution(admin: Tx, adminId: string, postId: string, decision: "publish" | "reject", note = "") {
  const actor = await requireAdminActor(admin, adminId, "community.moderate");
  const [p] = await admin<{ authorId: string; bodyMd: string; status: PostStatus }[]>`SELECT author_id, body_md, status FROM solution_posts WHERE id = ${postId}${admin.forUpdate()}`;
  if (!p) throw new ActionFailure("NOT_FOUND", "题解不存在。");
  if (decision === "reject" && !note.trim()) throw new ActionFailure("VALIDATION", "请写一句原因，作者会看到。", { fieldErrors: { note: "请填写原因" } });
  if (decision === "publish") {
    await admin`UPDATE solution_posts SET status = 'published', review_note = '', report_count = 0 WHERE id = ${postId}`;
    await admin`DELETE FROM solution_reports WHERE post_id = ${postId}`;
  } else {
    await admin`UPDATE solution_posts SET status = 'rejected', review_note = ${note.trim().slice(0, 200)} WHERE id = ${postId}`;
  }
  const kept = decision === "publish" && p.status === "published";
  await log(admin, { userId: adminId, targetId: postId, event: kept ? "kept" : decision === "publish" ? "approved" : "rejected", excerpt: note });
  await audit(admin, actor, kept ? "solution.keep" : decision === "publish" ? "solution.publish" : "solution.reject", { id: postId, label: p.bodyMd.slice(0, 80) });
  if (kept) return;
  await notify(admin, p.authorId, {
    kind: "account",
    title: decision === "publish" ? "你的题解已公开" : "你的题解没有通过审核",
    body: decision === "publish" ? `「${p.bodyMd.slice(0, 40)}」现在大家都能看到了。` : `原因：${note.trim().slice(0, 200)}。修改后可以重新提交。`,
  });
}

export type ModerationTerm = { term: string; category: Category; action: ModerationAction; createdAt: Date };

export async function listTerms(admin: Tx, adminId: string): Promise<ModerationTerm[]> {
  await requireAdminActor(admin, adminId, "community.moderate");
  const rows = await admin<{ term: string; category: string; action: ModerationAction; createdAt: Date }[]>`
    SELECT term, category, action, created_at FROM moderation_terms ORDER BY created_at DESC, term LIMIT 2000`;
  return rows.map((r) => ({ ...r, category: isCategory(r.category) ? r.category : "other" }));
}

export const termsInput = z.object({
  /** One word per line (commas also separate). */
  text: z.string().max(200_000),
  category: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]),
  action: z.enum(["block", "mask", "review"]),
});

/** Adds (or re-files) words; returns how many. */
export async function addTerms(admin: Tx, adminId: string, input: z.output<typeof termsInput>) {
  const actor = await requireAdminActor(admin, adminId, "community.moderate");
  const words = [...new Set(input.text.split(/[\n,，、]+/).map((w) => w.trim()).filter((w) => w.length >= 1 && w.length <= 50))];
  if (!words.length) throw new ActionFailure("VALIDATION", "没有可添加的词（每行一个，最长 50 字）。");
  if (words.length > 20_000) throw new ActionFailure("LIMIT", "一次最多导入 20000 个词。");
  for (const term of words) {
    await admin`
      INSERT INTO moderation_terms (term, category, action, created_by, created_at) VALUES (${term}, ${input.category}, ${input.action}, ${adminId}, ${admin.now})
      ON CONFLICT (term) DO UPDATE SET category = ${input.category}, action = ${input.action}`;
  }
  await audit(admin, actor, "moderation.terms_add", { label: `${CATEGORIES[input.category]} · ${words.length} 个词` }, { action: input.action });
  return words.length;
}

export async function removeTerm(admin: Tx, adminId: string, term: string) {
  const actor = await requireAdminActor(admin, adminId, "community.moderate");
  await admin`DELETE FROM moderation_terms WHERE term = ${term}`;
  await audit(admin, actor, "moderation.term_remove", { label: term.slice(0, 50) });
}

export async function setCommunity(admin: Tx, adminId: string, input: { enabled: boolean; linkAllow: string }) {
  const actor = await requireAdminActor(admin, adminId, "community.moderate");
  const domains = [...new Set(input.linkAllow.split(/[\s,，]+/).map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean))];
  if (domains.some((d) => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d))) throw new ActionFailure("VALIDATION", "白名单只填域名，例如 juejin.cn。", { fieldErrors: { linkAllow: "格式不对" } });
  const linkAllow = domains.join("\n").slice(0, 2000);
  await admin`UPDATE community_settings SET enabled = ${input.enabled}, link_allow = ${linkAllow}, updated_at = ${admin.now} WHERE id = 1`;
  await audit(admin, actor, "community.settings", { label: input.enabled ? "开放题解区" : "关闭题解区" }, { linkAllow: domains });
}

export type LogEntry = { id: string; event: string; categories: string; terms: string; excerpt: string; userEmail: string | null; createdAt: Date };

/** The latest handled items (refusals, holds, reports, decisions). */
export async function moderationLog(admin: Tx, adminId: string, limit = 100): Promise<LogEntry[]> {
  await requireAdminActor(admin, adminId, "community.moderate");
  return admin<LogEntry[]>`
    SELECT l.id, l.event, l.categories, l.terms, l.excerpt, u.email AS user_email, l.created_at
    FROM moderation_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.created_at DESC LIMIT ${limit}`;
}

