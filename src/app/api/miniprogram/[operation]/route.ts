import type { CodingKey, OutputKey } from "@/lib/question-types";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { createSession, currentSessionToken, getSessionUser, issueSession, revokeSession, withApiSession } from "@/lib/auth/session";
import { system, withUser, type Tx } from "@/lib/db";
import { writesClosed } from "@/lib/maintenance";
import { attachmentName, jsonError, PRIVATE_HEADERS } from "@/lib/http";
import { BodyLimitError, readBodyLimited } from "@/lib/request-body";
import type { ActionResult } from "@/lib/result";
import { QUESTION_TYPES } from "@/lib/question-types";
import { LIMITS } from "@/lib/validation/limits";
import { checkCredentials, credentialsInput, loginClientAddress } from "@/features/auth/credentials";
import { allowLoginAttempt, recordLoginFailure } from "@/features/auth/throttle";
import { changePasswordAction, deleteAccountAction, updateDisplayNameAction } from "@/features/auth/account-actions";
import { createHandoff, isTicket, redeemHandoff } from "@/features/auth/handoff";
import { linkWechat, signInWithWechat, unlinkWechat, wechatCode, wechatEnabled, wechatLinked } from "@/features/auth/wechat";
import * as questions from "@/features/questions/actions";
import { parseQuestionFilters } from "@/features/questions/filters";
import { getEditableQuestion, getReviewHistory, listQuestions, type EditableQuestion } from "@/features/questions/service";
import { questionNotes } from "@/features/questions/notes";
import { serverJudgeLanguages } from "@/features/questions/coding-judge";
import { casesBytes, type CodingCase } from "@/lib/coding-task";
import * as practice from "@/features/practice/actions";
import { getProfile, getTodayOverview, listPracticePresets, openSessionView } from "@/features/practice/service";
import * as knowledge from "@/features/knowledge/actions";
import { getKnowledge, knowledgeBacklinks, listKnowledge, markKnowledgeViewed } from "@/features/knowledge/service";
import { knowledgeCounts, knowledgeQueue, quickReviewItems } from "@/features/knowledge/review-service";
import * as exams from "@/features/exams/actions";
import { getExamView, listExams } from "@/features/exams/service";
import { weightedScore } from "@/features/exams/schemas";
import { getEngagement } from "@/features/engagement/service";
import { settleDailyPoints } from "@/features/points/service";
import { listWrongBook, wrongBookCount } from "@/features/wrongbook/service";
import { removeFromWrongBookAction } from "@/features/wrongbook/actions";
import { listTags, listTopics } from "@/features/taxonomy/service";
import * as taxonomy from "@/features/taxonomy/actions";
import * as plans from "@/features/plans/actions";
import { listPlans, planProgress } from "@/features/plans/service";
import { accuracyByType, hardestQuestions, reviewForecast } from "@/features/insights/service";
import { autoSyncOfficial, listOfficialBanks } from "@/features/banks/service";
import { subscribeAction } from "@/features/banks/actions";
import * as trash from "@/features/trash/actions";
import { saveSettingsAction } from "@/features/settings/actions";
import { saveSchedulerAction } from "@/features/settings/scheduler-actions";
import { bothConfigs } from "@/lib/review/config";
import { commitQuestionImportAction, previewQuestionImportAction } from "@/features/import-export/actions";
import { CSV_COLUMNS, toCsv } from "@/features/import-export/csv";
import { GET as exportBackup } from "@/app/api/backup/route";
import { POST as restoreBackup } from "@/app/api/backup/restore/route";
import { GET as exportQuestions } from "@/app/api/export/questions/route";
import { GET as exportKnowledge } from "@/app/api/export/knowledge/route";
import { POST as importKnowledge } from "@/app/api/import/knowledge/route";
import { GET as getAttachment } from "@/app/api/attachments/[id]/route";

const uuid = z.uuid();
const number = z.number().int();
const bool = z.boolean();
const elapsed = number.min(0).max(24 * 3600_000).optional();
const types = z.array(z.enum(QUESTION_TYPES)).min(1).max(QUESTION_TYPES.length).optional();
const taxonomyKind = z.enum(["topic", "tag"]);
const planStatus = z.enum(["active", "archived"]);
const filters = z.record(z.string(), z.string()).transform(parseQuestionFilters);
const requestLimit = LIMITS.csvMaxBytes * 6 + 64 * 1024;

function required<T>(value: T | null | undefined, message: string): T {
  if (value == null) throw new ActionFailure("NOT_FOUND", message);
  return value;
}

type Operation = (body: unknown) => Promise<ActionResult<unknown>>;

/** The mini program edits hidden tests as text in one field: more than this is left to the website. */
const editableThere = (cases: CodingCase[]) => cases.length <= 50 && casesBytes(cases) <= 200_000;

function withFewCases({ judgeCases, ...item }: EditableQuestion) {
  return editableThere(judgeCases) ? { ...item, judgeCases } : { ...item, caseCount: judgeCases.length };
}

/** An editor that was not given the hidden tests may send an empty list of them: they stay as they are. */
async function keepManyCases(id: string, input: unknown): Promise<unknown> {
  if (!input || typeof input !== "object" || !("judgeCases" in input) || !Array.isArray(input.judgeCases) || input.judgeCases.length) return input;
  const user = await getSessionUser();
  const stored = user && (await withUser(user.id, (tx) => getEditableQuestion(tx, id)));
  return stored && !editableThere(stored.judgeCases) ? { ...input, judgeCases: undefined } : input;
}

function call<S extends z.ZodType>(schema: S, fn: (input: z.output<S>) => Promise<ActionResult<unknown>>): Operation {
  return async (body) => {
    const result = schema.safeParse(body);
    return result.success
      ? fn(result.data)
      : { ok: false, code: "VALIDATION", message: result.error.issues[0]?.message ?? "请求参数有误。" };
  };
}

function query<S extends z.ZodType, T>(
  schema: S,
  fn: (tx: Tx, ownerId: string, input: z.output<S>) => Promise<T>,
): Operation {
  return call(schema, (input) => authed((user) => withUser(user.id, (tx) => fn(tx, user.id, input)), { readOnly: true }));
}

const operations = {
  logout: () => authed(async () => {
    const token = await currentSessionToken();
    if (token) await revokeSession(token);
  }, { readOnly: true }),
  profile: () => authed(async (user) => ({
    user,
    wechatEnabled: wechatEnabled(),
    wechatLinked: await wechatLinked(user.id),
    ...await withUser(user.id, async (tx) => {
      const settings = await getProfile(tx, user.id);
      return { settings, scheduler: bothConfigs(settings.schedulerParams), activity: await getEngagement(tx, user.id, 84) };
    }),
  }), { readOnly: true }),
  "profile-save": saveSettingsAction,
  "scheduler-save": saveSchedulerAction,
  "profile-name": call(z.string().max(50), updateDisplayNameAction),
  "profile-password": changePasswordAction,
  "profile-delete": deleteAccountAction,
  "wechat-bind": call(wechatCode, (code) => authed((user) => linkWechat(user.id, code))),
  "wechat-unbind": () => authed((user) => unlinkWechat(user.id)),
  // A one-time ticket that signs the web-view in as this user (see /api/miniprogram/web-session).
  "web-ticket": () => authed((user) => createHandoff(user.id, "web"), { readOnly: true }),
  today: query(z.unknown(), async (tx, owner) => {
    await autoSyncOfficial(tx, owner);
    const overview = await getTodayOverview(tx, owner);
    const [activity, wrongCount, cards, presets, [exam], official] = await Promise.all([
      getEngagement(tx, owner, 7), wrongBookCount(tx), knowledgeCounts(tx),
      listPracticePresets(tx, owner),
      tx<{ id: string; title: string }[]>`
        SELECT id, title FROM exams WHERE ${tx.owner()} AND status = 'active'
          AND (deadline_at IS NULL OR deadline_at > ${tx.now}) ORDER BY started_at DESC LIMIT 1`,
      overview.activeTotal ? [] : listOfficialBanks(tx),
    ]);
    await settleDailyPoints(tx, owner, activity);
    return { overview, activity, wrongCount, cards, presets, official, exam: exam ?? null };
  }),
  taxonomy: query(z.unknown(), async (tx) => ({ topics: await listTopics(tx), tags: await listTags(tx) })),
  "taxonomy-create": call(z.object({ kind: taxonomyKind, input: z.unknown() }), ({ kind, input }) => taxonomy.createTaxonomyAction(kind, input)),
  "taxonomy-update": call(z.object({ kind: taxonomyKind, id: uuid, input: z.unknown() }), ({ kind, id, input }) => taxonomy.updateTaxonomyAction(kind, id, input)),
  "taxonomy-delete": call(z.object({ kind: taxonomyKind, id: uuid }), ({ kind, id }) => taxonomy.deleteTaxonomyAction(kind, id)),
  "taxonomy-merge": call(z.object({ kind: taxonomyKind, id: uuid, target: uuid }), ({ kind, id, target }) => taxonomy.mergeTaxonomyAction(kind, id, target)),
  "taxonomy-clean": call(taxonomyKind, taxonomy.deleteUnusedTaxonomyAction),
  plans: query(z.enum(["active", "archived", "all"]), async (tx, owner, status) => {
    const { timezone } = await getProfile(tx, owner);
    return Promise.all((await listPlans(tx, status)).map((plan) => planProgress(tx, plan, timezone)));
  }),
  "plan-create": plans.createPlanAction,
  "plan-update": call(z.object({ id: uuid, version: number, input: z.unknown() }), ({ id, version, input }) => plans.updatePlanAction(id, version, input)),
  "plan-status": call(z.object({ id: uuid, status: planStatus }), ({ id, status }) => plans.setPlanStatusAction(id, status)),
  "plan-delete": call(uuid, plans.deletePlanAction),
  insights: query(z.unknown(), async (tx, owner) => {
    const profile = await getProfile(tx, owner);
    const [accuracy, hardest, forecast] = await Promise.all([
      accuracyByType(tx), hardestQuestions(tx), reviewForecast(tx, profile.timezone, profile.dailyNewLimit),
    ]);
    return { accuracy, hardest, forecast };
  }),
  questions: query(filters, async (tx, owner, filter) => {
    await autoSyncOfficial(tx, owner);
    return listQuestions(tx, filter);
  }),
  question: query(uuid, async (tx, _owner, id) => ({
    item: withFewCases(required(await getEditableQuestion(tx, id), "题目不存在。")),
    history: await getReviewHistory(tx, id),
    note: (await questionNotes(tx, [id])).get(id)?.bodyMd ?? "",
  })),
  "question-create": questions.createQuestionAction,
  "question-update": call(z.object({ id: uuid, version: number, input: z.unknown() }), async ({ id, version, input }) =>
    questions.updateQuestionAction(id, version, await keepManyCases(id, input))),
  "question-archive": call(z.object({ id: uuid, archived: bool }), ({ id, archived }) => questions.setQuestionArchivedAction(id, archived)),
  "question-star": call(z.object({ id: uuid, starred: bool }), ({ id, starred }) => questions.setQuestionStarredAction(id, starred)),
  "question-reset": call(uuid, questions.resetProgressAction),
  "question-note": call(z.object({ id: uuid, text: z.string() }), ({ id, text }) => questions.saveQuestionNoteAction(id, text)),
  "question-picker": call(z.string().max(100), questions.searchQuestionsAction),
  "knowledge-picker": call(z.string().max(100), knowledge.searchKnowledgeAction),
  knowledge: query(filters, (tx, _owner, { topic, tag, ...filter }) =>
    listKnowledge(tx, { ...filter, topic: topic?.[0], tag: tag?.[0] })),
  "knowledge-item": query(uuid, async (tx, _owner, id) => {
    const item = required(await getKnowledge(tx, id), "知识点不存在。");
    await markKnowledgeViewed(tx, id);
    return { item, backlinks: await knowledgeBacklinks(tx, id) };
  }),
  "knowledge-create": knowledge.createKnowledgeAction,
  "knowledge-update": call(z.object({ id: uuid, version: number, input: z.unknown() }), ({ id, version, input }) =>
    knowledge.updateKnowledgeAction(id, version, input)),
  "knowledge-archive": call(z.object({ id: uuid, archived: bool }), ({ id, archived }) => knowledge.setKnowledgeArchivedAction(id, archived)),
  "knowledge-star": call(z.object({ id: uuid, starred: bool }), ({ id, starred }) => knowledge.setKnowledgeStarredAction(id, starred)),
  "knowledge-queue": call(uuid, (id) => knowledge.markKnowledgeReadAction(id, true)),
  "knowledge-cards": query(z.unknown(), async (tx) =>
    (await knowledgeQueue(tx)).map((card) => ({ ...card, requestId: randomUUID() }))),
  "knowledge-rate": knowledge.rateKnowledgeCardAction,
  "knowledge-quick": query(z.unknown(), (tx) => quickReviewItems(tx)),
  wrong: query(z.object({ resolved: bool.optional(), topic: uuid.optional() }), (tx, _owner, options) => listWrongBook(tx, options)),
  "wrong-remove": call(z.array(uuid).min(1).max(100), removeFromWrongBookAction),
  official: query(z.unknown(), (tx) => listOfficialBanks(tx)),
  "official-join": call(uuid, (bankId) => subscribeAction({ bankId })),
  "practice-daily": call(z.object({ minutes: number, replace: bool.optional(), types }), ({ minutes, replace, types }) =>
    practice.startDailySessionAction(minutes, replace, types)),
  "practice-start": call(z.object({ config: z.unknown(), replace: bool.optional() }), ({ config, replace }) =>
    practice.startPracticeSessionAction(config, replace)),
  "practice-pool": practice.practicePoolAction,
  "practice-filtered": call(z.object({ filters: z.record(z.string(), z.string()), size: number, replace: bool.optional() }), ({ filters, size, replace }) =>
    practice.startCustomSessionAction(filters, size, replace)),
  "practice-preset-save": call(z.object({ name: z.string(), config: z.unknown() }), ({ name, config }) =>
    practice.savePracticePresetAction(name, config)),
  "practice-preset-delete": call(uuid, practice.deletePracticePresetAction),
  "practice-questions": call(z.object({ ids: z.array(uuid), replace: bool.optional() }), ({ ids, replace }) =>
    practice.startQuestionsSessionAction(ids, replace)),
  "practice-session": query(uuid, async (tx, _owner, id) => {
    const session = required(await openSessionView(tx, id), "练习不存在。");
    return {
      ...session,
      judgeLanguages: serverJudgeLanguages(),
      items: session.items.map((item) => {
        const revealed = item.status === "rated" || (item.status === "pending" && item.response !== null && !item.submissions?.length);
        return {
          ...item,
          submissions: item.submissions?.map(({ code: _code, ...submission }) => submission),
          revealed,
          answerKey: revealed ? item.answerKey : null,
          answerMd: revealed ? item.answerMd : "",
          keyPointsMd: revealed ? item.keyPointsMd : "",
          pitfallsMd: revealed ? item.pitfallsMd : "",
          personalAnswerMd: revealed ? item.personalAnswerMd : "",
          blankCount: item.answerKey && "blanks" in item.answerKey ? item.answerKey.blanks.length : 0,
          coding: item.type === "coding" && item.answerKey
            ? { language: (item.answerKey as CodingKey).language, starter: (item.answerKey as CodingKey).starter, samples: (item.answerKey as CodingKey).samples }
            : null,
          // 代码输出题: the snippet is part of the question (its output is the answer).
          snippet: item.type === "output" && item.answerKey ? { language: (item.answerKey as OutputKey).language, code: (item.answerKey as OutputKey).code } : null,
          requestId: randomUUID(),
        };
      }),
    };
  }),
  "practice-answer": practice.answerItemAction,
  "practice-code-run": call(
    z.object({ questionId: uuid, code: z.string(), language: z.string() }),
    (input) => practice.runCodeAction({ ...input, scope: "samples" }),
  ),
  "practice-code-submit": call(
    z.object({ sessionId: uuid, itemId: uuid, code: z.string(), language: z.string(), viewedAnswer: bool,
      requestId: uuid, expectedStateVersion: number, elapsedMs: elapsed, spentMs: elapsed.optional() }),
    practice.submitCodeAction,
  ),
  "practice-rate": practice.rateItemAction,
  "practice-skip": call(z.object({ sessionId: uuid, itemId: uuid, elapsedMs: elapsed }), ({ sessionId, itemId, elapsedMs }) =>
    practice.skipItemAction(sessionId, itemId, elapsedMs)),
  "practice-pause": call(z.object({ id: uuid, elapsedMs: elapsed }), ({ id, elapsedMs }) => practice.pauseSessionAction(id, elapsedMs)),
  "practice-finish": call(z.object({ id: uuid, elapsedMs: elapsed }), ({ id, elapsedMs }) => practice.finishSessionAction(id, elapsedMs)),
  "practice-undo": call(z.object({ sessionId: uuid, itemId: uuid }), ({ sessionId, itemId }) => practice.undoRatingAction(sessionId, itemId)),
  exams: query(z.unknown(), (tx) => listExams(tx)),
  exam: call(uuid, (id) => authed(async ({ id: owner }) => {
    const closed = await writesClosed(owner);
    const exam = required(await withUser(owner, (tx) => getExamView(tx, owner, id, closed?.since)), "考试不存在。");
    return { ...exam, score: exam.status === "submitted" ? weightedScore(exam.config, exam.items) : null };
  }, { readOnly: true })),
  // 维护模式, for the notice at the top of 今日 (null: everything can be saved).
  maintenance: () => authed(async (user) => {
    const closed = await writesClosed(user.id);
    return closed && { message: closed.message };
  }, { readOnly: true }),
  "exam-pool": exams.examPoolAction,
  "exam-create": exams.createExamAction,
  "exam-answer": exams.saveExamAnswerAction,
  "exam-submit": call(uuid, (id) => exams.submitExamAction(id)),
  "exam-rate": exams.rateExamItemAction,
  trash: call(z.unknown(), trash.trashAction),
  "trash-restore": call(z.unknown(), trash.restoreTrashAction),
  "exam-delete": call(uuid, exams.deleteExamAction),
  "import-preview": previewQuestionImportAction,
  "import-commit": commitQuestionImportAction,
  "request-id": () => Promise.resolve({ ok: true, data: randomUUID() }),
} satisfies Record<string, Operation>;

const statusByCode = {
  UNAUTHENTICATED: 401, FORBIDDEN: 403, VALIDATION: 422, CONFLICT: 409, NOT_FOUND: 404, LIMIT: 413, MAINTENANCE: 503, ERROR: 500,
} as const;

function respond(result: ActionResult<unknown>) {
  return Response.json(result, { status: result.ok ? 200 : statusByCode[result.code], headers: PRIVATE_HEADERS });
}

async function jsonBody(request: Request, limit: number): Promise<unknown> {
  const bytes = await readBodyLimited(request, limit);
  return JSON.parse(Buffer.from(bytes).toString("utf8"));
}

export async function POST(request: Request, context: RouteContext<"/api/miniprogram/[operation]">) {
  const { operation } = await context.params;
  try {
    if (operation === "capabilities") return respond({ ok: true, data: { wechatLogin: wechatEnabled() } });
    if (operation === "wechat-login") {
      if (!wechatEnabled()) return jsonError(404, "NOT_FOUND", "此站点未启用微信登录。");
      const parsed = wechatCode.safeParse(await jsonBody(request, 4096));
      if (!parsed.success) return jsonError(422, "VALIDATION", "微信登录凭证无效，请重试。");
      const client = "wechat:" + await loginClientAddress();
      const attempt = "wechat:" + parsed.data;
      if (!(await allowLoginAttempt(attempt, client))) return jsonError(429, "LIMIT", "尝试次数过多，请 10 分钟后再试。");
      try {
        return respond({ ok: true, data: await signInWithWechat(parsed.data) });
      } catch (error) {
        if (error instanceof ActionFailure && (error.code === "VALIDATION" || error.code === "FORBIDDEN")) {
          await recordLoginFailure(attempt, client);
        }
        throw error;
      }
    }
    if (operation === "handoff") {
      // The website opened a native page with a ticket: exchange it for this side's bearer token.
      const ticket = await jsonBody(request, 1024);
      const userId = isTicket(ticket) ? await redeemHandoff(ticket, "native") : null;
      if (!userId) return jsonError(403, "FORBIDDEN", "登录凭证已失效，请返回重试。");
      return respond({ ok: true, data: { ...await issueSession(userId), userId } });
    }
    if (operation === "login") {
      const parsed = credentialsInput.safeParse(await jsonBody(request, 4096));
      if (!parsed.success) return jsonError(422, "VALIDATION", parsed.error.issues[0]?.message ?? "请输入邮箱和密码。");
      const login = await checkCredentials(parsed.data);
      if (!login.ok) return jsonError(login.limited ? 429 : 403, "FORBIDDEN", login.message);
      return respond({ ok: true, data: { ...await issueSession(login.userId, system(), null, "miniprogram"), userId: login.userId } });
    }
    return await withApiSession(request, async () => {
      if (operation === "restore") return restoreBackup(request);
      if (operation === "import-knowledge") return importKnowledge(request);
      if (!Object.hasOwn(operations, operation)) return jsonError(404, "NOT_FOUND", "接口不存在。");
      const handler = operations[operation as keyof typeof operations] as Operation;
      const limit = operation.startsWith("import-") ? requestLimit : 2 * 1024 * 1024;
      return respond(await handler(await jsonBody(request, limit)));
    });
  } catch (error) {
    if (error instanceof ActionFailure) return jsonError(statusByCode[error.code], error.code, error.message);
    if (error instanceof BodyLimitError) return jsonError(413, "LIMIT", error.message);
    if (error instanceof SyntaxError) return jsonError(400, "VALIDATION", "请求内容无效。");
    console.error("[miniprogram]", error);
    return jsonError(500, "ERROR", "服务器暂时无法完成操作，请稍后重试。");
  }
}

/** A same-site path to continue to after signing the web-view in, or the home page. */
function safeNext(value: string | null) {
  return value && /^\/(?![/\\])[\x21-\x7e]*$/.test(value) ? value : "/";
}

/**
 * The web-view's sign-in: redeems a "web" ticket made by the native side, sets the session cookie
 * and continues to `next`. Only the mini program's web-view may use it, so a link to it sent
 * anywhere else cannot sign a browser into someone else's account.
 */
async function webSession(request: Request) {
  const url = new URL(request.url);
  const fromMiniProgram = /miniProgram/i.test(request.headers.get("user-agent") ?? "");
  const ticket = url.searchParams.get("ticket");
  const userId = fromMiniProgram && isTicket(ticket) ? await redeemHandoff(ticket, "web") : null;
  if (userId) await createSession(userId);
  const next = userId ? safeNext(url.searchParams.get("next")) : "/login?expired=1";
  return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: next } });
}

export async function GET(request: Request, context: RouteContext<"/api/miniprogram/[operation]">) {
  const { operation } = await context.params;
  if (operation === "web-session") return webSession(request);
  return withApiSession(request, () => {
    if (operation === "backup") return exportBackup(request);
    if (operation === "export-questions") return exportQuestions(request);
    if (operation === "export-knowledge") return exportKnowledge();
    if (operation === "import-template") return Promise.resolve(new Response(toCsv([...CSV_COLUMNS], []), {
      headers: { ...PRIVATE_HEADERS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": attachmentName("zhilecto-template", "csv") },
    }));
    if (operation === "attachment") {
      const id = uuid.safeParse(new URL(request.url).searchParams.get("id"));
      if (id.success) return getAttachment(request, { params: Promise.resolve({ id: id.data }) });
    }
    return Promise.resolve(jsonError(404, "NOT_FOUND", "接口不存在。"));
  });
}
