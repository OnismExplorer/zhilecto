"use server";

import { codingHint, MAX_HINT_LEVEL, reviewCode } from "./coding-help";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionFailure, authed } from "@/lib/action";
import { assertWritable } from "@/lib/maintenance";
import { withUser } from "@/lib/db";
import { getQuestion } from "@/features/questions/service";
import { listTags, listTopics } from "@/features/taxonomy/service";
import { generate, requireAi, reserveCall } from "./client";
import type { AiFeature } from "./usage";
import { AI_CASE_COUNTS, CODING_LIMITS } from "@/lib/coding-task";
import { CODING_LANGUAGES } from "@/lib/question-types";
import { classifyOutput, codingCasesOutput, draftQuestion, followupOutput, splitOutput } from "./schemas";
import { acceptDraft, createDraft, discardDraft } from "./service";
import { draftSimilarQuestions, reviewWrongAnswer } from "./review";
import { askInput, askLibrary, saveAnswer } from "./ask";
import { analyseJobDescription, createPlanFromJd } from "./jd-plan";
import { planInput } from "@/features/plans/service";

const RULES = `你在帮助用户整理自己的面试复习题库。用简体中文输出。
- 只依据用户提供的材料，不要编造材料里没有的经历或数据；材料不足时答案写成要点并保持简短。
- 题干是一个清楚的问题；核心要点用 Markdown 列表；完整答案用 Markdown，可含代码块。
- 不评判用户回答的对错，不宣称“掌握”。`;

const existingTaxonomy = (topics: string[], tags: string[]) =>
  `已有专题：${topics.join("、") || "（无）"}\n已有标签：${tags.slice(0, 80).join("、") || "（无）"}\n优先复用已有专题和标签。`;

async function newCall(userId: string, feature: AiFeature) {
  const access = await requireAi(userId);
  return withUser(userId, (tx) => reserveCall(tx, access, feature));
}

const TYPE_RULES: Record<string, string> = {
  essay: "问答题 type=essay：answer_md 为完整答案。",
  single: "单选题 type=single：options 给出 4 个选项（文字，不带 A/B 前缀），correct 为唯一正确选项的下标（从 0 开始），干扰项要合理；answer_md 写解析。",
  multiple: "多选题 type=multiple：options 给出 4–5 个选项，correct 为全部正确选项的下标；answer_md 写解析。",
  judge: "判断题 type=judge：题干是一句陈述，judge 为 true（正确）或 false（错误）；answer_md 写解析。",
  blank: "填空题 type=blank：题干中用 ___ 标出每个空，blanks 依次给出每个空可接受的答案（同义写法放同一个数组）；answer_md 写解析。",
};
const typeRules = (types: string[]) =>
  `题型：只出以下题型，并尽量均衡搭配：\n${types.map((t) => `- ${TYPE_RULES[t]}`).join("\n")}\n不需要的字段可以省略。`;

/** 问资料: an answer from the account's own notes and questions, with its sources. */
export async function askLibraryAction(input: unknown) {
  return authed(
    async (user) => {
      await assertWritable(user.id);
      return askLibrary(user.id, askInput.parse(input));
    },
    { readOnly: true },
  );
}

export async function saveAnswerAction(input: unknown) {
  return authed(async (user) => {
    const row = await withUser(user.id, (tx) => saveAnswer(tx, user.id, input as Parameters<typeof saveAnswer>[2]));
    revalidatePath("/knowledge");
    return row;
  });
}

/** 拆题: turn interview notes / an article into question drafts. */
export async function aiSplitAction(input: unknown) {
  return authed(async (user) => {
    const { text, topic, types } = z
      .object({
        text: z.string().trim().min(20, "请至少粘贴 20 个字的材料").max(20_000, "材料最多 20,000 字，请分段处理"),
        topic: z.string().trim().max(50).default(""),
        types: z.array(z.enum(["essay", "single", "multiple", "judge", "blank"])).min(1).max(5).default(["essay"]),
      })
      .parse(input);
    const ctx = await withUser(user.id, async (tx) => {
      return { topics: (await listTopics(tx)).map((t) => t.name), tags: (await listTags(tx)).map((t) => t.name) };
    });
    const call = await newCall(user.id, "split");
    const { data, model } = await generate(
      call,
      `${RULES}\n任务：从材料中拆出适合复习的面试题（最多 30 道），每题给出核心要点与完整答案，并建议专题、标签和难度（easy/medium/hard）。\n${typeRules(types)}\n${existingTaxonomy(ctx.topics, ctx.tags)}${topic ? `\n用户指定专题：${topic}` : ""}`,
      `<material>\n${text}\n</material>`,
      splitOutput,
    );
    if (!data.questions.length) throw new ActionFailure("VALIDATION", "没有从这段材料中拆出题目。");
    const first = text.split("\n").find((l) => l.trim()) ?? "材料";
    const draft = await withUser(user.id, (tx) =>
      createDraft(tx, user.id, { kind: "split", title: `拆题：${first.trim().slice(0, 40)}`, payload: data, model }),
    );
    revalidatePath("/manage/ai");
    return { draftId: draft.id, count: data.questions.length };
  });
}

/** 分类: suggest topics and tags for unclassified (or selected) questions. */
export async function aiClassifyAction(input: unknown) {
  return authed(async (user) => {
    const { ids } = z.object({ ids: z.array(z.uuid()).max(30).optional() }).parse(input ?? {});
    const ctx = await withUser(user.id, async (tx) => {
      const rows = ids?.length
        ? await tx<{ id: string; prompt: string }[]>`
            SELECT id, substr(prompt, 1, 400) AS prompt FROM questions WHERE ${tx.owner()} AND id IN ${tx.in(ids)}`
        : await tx<{ id: string; prompt: string }[]>`
            SELECT id, substr(prompt, 1, 400) AS prompt FROM questions
            WHERE ${tx.owner()} AND archived_at IS NULL AND topic_id IS NULL ORDER BY created_at LIMIT 30`;
      return { rows, topics: (await listTopics(tx)).map((t) => t.name), tags: (await listTags(tx)).map((t) => t.name) };
    });
    if (!ctx.rows.length) throw new ActionFailure("VALIDATION", "没有需要分类的题目（所有题目都已有专题）。");
    const call = await newCall(user.id, "classify");
    const { data, model } = await generate(
      call,
      `${RULES}\n任务：为每道题建议一个专题和 1–3 个标签，按原 id 返回，不要改写题目。\n${existingTaxonomy(ctx.topics, ctx.tags)}`,
      JSON.stringify(ctx.rows.map((r) => ({ id: r.id, prompt: r.prompt }))),
      classifyOutput,
    );
    const known = new Map(ctx.rows.map((r) => [r.id, r.prompt.slice(0, 120)]));
    const items = data.items.filter((i) => known.has(i.id));
    if (!items.length) throw new ActionFailure("ERROR", "AI 没有返回可用的分类建议，请重试。");
    const draft = await withUser(user.id, (tx) =>
      createDraft(tx, user.id, {
        kind: "classify",
        title: `分类建议：${items.length} 道题`,
        payload: { items, questions: Object.fromEntries(items.map((i) => [i.id, known.get(i.id)!])) },
        model,
      }),
    );
    revalidatePath("/manage/ai");
    return { draftId: draft.id, count: items.length };
  });
}

/** 追问: follow-up questions an interviewer might ask next. */
export async function aiFollowupAction(questionId: string) {
  return authed(async (user) => {
    const id = z.uuid().parse(questionId);
    const q = await withUser(user.id, async (tx) => {
      return getQuestion(tx, id);
    });
    if (!q) throw new ActionFailure("NOT_FOUND", "题目不存在。");
    const call = await newCall(user.id, "followup");
    const { data, model } = await generate(
      call,
      `${RULES}\n任务：作为面试官，针对这道题和参考答案提出 3–5 个由浅入深的追问，每个追问附简洁的参考答案。`,
      `<question>\n${q.prompt}\n</question>\n<key_points>\n${q.keyPointsMd}\n</key_points>\n<answer>\n${q.answerMd.slice(0, 12_000)}\n</answer>`,
      followupOutput,
    );
    const draft = await withUser(user.id, (tx) =>
      createDraft(tx, user.id, {
        kind: "followup",
        title: `追问：${q.prompt.slice(0, 40)}`,
        payload: { ...data, sourcePrompt: q.prompt.slice(0, 300), topic: q.topicName ?? "" },
        model,
        sourceQuestionId: id,
      }),
    );
    revalidatePath("/manage/ai");
    return { draftId: draft.id, count: data.followups.length };
  });
}

const CASE_RULES = `你在帮助出题人为一道标准输入输出的编程题编写测试用例。
- 只依据题干、公开样例和参考解答推断输入格式与数据范围，不要添加题目没有的条件。
- 每个输入必须严格符合题目的输入格式，能直接作为程序的标准输入；行末不要多余空格，以换行结尾。
- 用例要互不相同且不同于样例，覆盖：一般情况、边界（题目允许的最小 / 最大规模和取值、单个元素等）、容易写错的特殊情况。
- note 用一句简短的中文说明这个用例测什么，例如“边界：n=1”。`;

/** Drafts test cases from the statement and public samples (never hidden tests). Nothing is saved. */
export async function aiCodingCasesAction(input: unknown) {
  return authed(
    async (user) => {
      await assertWritable(user.id);
      const data = z
        .object({
          title: z.string().trim().max(200).default(""),
          prompt: z.string().trim().min(5, "请先填写题干，AI 需要根据题目要求编写用例。").max(20_000, "题干最多 20,000 字"),
          samples: z.array(z.object({ stdin: z.string().max(CODING_LIMITS.caseChars), expected: z.string().max(CODING_LIMITS.caseChars) })).max(3).default([]),
          reference: z.object({ language: z.enum(CODING_LANGUAGES), code: z.string().max(20_000) }).nullable().default(null),
          count: z.number().int().min(1).max(Math.max(...AI_CASE_COUNTS)),
          withOutputs: z.boolean(),
          notes: z.string().trim().max(500).default(""),
        })
        .parse(input);
      const call = await newCall(user.id, "coding_cases");
      // Inputs share an output budget: more cases means shorter ones.
      const perCase = Math.min(2000, Math.floor(20_000 / data.count));
      const clip = (s: string) => (s.length > 2000 ? `${s.slice(0, 2000)}\n…（已截断）` : s);
      const { data: out, model } = await generate(
        call,
        `${CASE_RULES}\n- 每个输入不超过 ${perCase} 字符；需要大规模数据时，在这个长度内取尽量大的规模。\n${data.withOutputs ? "- expected 给出正确程序对该输入的精确标准输出，逐步计算并核对。" : "- 不需要给出 expected，期望输出会由参考解答运行得到。"}\n任务：生成 ${data.count} 个测试用例。`,
        [
          `<problem>\n${data.title ? `${data.title}\n\n` : ""}${data.prompt}\n</problem>`,
          data.samples.length ? `<samples>\n${JSON.stringify(data.samples.map((c) => ({ input: clip(c.stdin), output: clip(c.expected) })))}\n</samples>` : "",
          data.reference?.code.trim() ? `<reference_solution language="${data.reference.language}">\n${data.reference.code}\n</reference_solution>` : "",
          data.notes ? `<author_notes>\n${data.notes}\n</author_notes>` : "",
        ].filter(Boolean).join("\n"),
        codingCasesOutput,
      );
      const text = (s: string) => {
        const t = s.replace(/\r\n?/g, "\n");
        return t && !t.endsWith("\n") ? `${t}\n` : t;
      };
      const seen = new Set(data.samples.map((c) => text(c.stdin).trim()));
      const cases = out.cases
        .map((c) => ({ stdin: text(c.stdin), expected: data.withOutputs ? text(c.expected ?? "") : "", note: c.note?.trim().slice(0, 80) ?? "" }))
        .filter((c) => c.stdin.trim() && c.stdin.length <= CODING_LIMITS.caseChars && !seen.has(c.stdin.trim()) && seen.add(c.stdin.trim()))
        .slice(0, data.count);
      if (!cases.length) throw new ActionFailure("ERROR", "AI 没有生成可用的测试用例，请补充题干中的输入格式后重试。");
      return { cases, model };
    },
    { readOnly: true },
  );
}

/** 分级提示 for a coding question in practice (levels 1–3, each giving away more; never the code). */
export async function aiCodingHintAction(input: unknown) {
  return authed(async (user) => {
    const { questionId, level, code, language } = z
      .object({ questionId: z.uuid(), level: z.number().int().min(1).max(MAX_HINT_LEVEL), code: z.string().max(100000), language: z.enum(CODING_LANGUAGES) })
      .parse(input);
    return codingHint(user.id, questionId, level, code, language);
  });
}

/** 代码点评 of an accepted coding answer. */
export async function aiCodeReviewAction(input: unknown) {
  return authed(async (user) => {
    const { questionId, code, language } = z.object({ questionId: z.uuid(), code: z.string().trim().min(1).max(100000), language: z.enum(CODING_LANGUAGES) }).parse(input);
    return reviewCode(user.id, questionId, code, language);
  });
}

/** AI analysis of why a practice answer was wrong (saved with the item). */
export async function aiReviewItemAction(sessionId: string, itemId: string) {
  return authed(async (user) => reviewWrongAnswer(user.id, z.uuid().parse(sessionId), z.uuid().parse(itemId)));
}

/** 举一反三: 1–5 new questions on the same point, into the drafts inbox. */
export async function aiSimilarQuestionsAction(questionId: string, count: number) {
  return authed(async (user) => {
    const res = await draftSimilarQuestions(user.id, z.uuid().parse(questionId), z.number().int().min(1).max(5).parse(count));
    revalidatePath("/manage/ai");
    return res;
  });
}

/** Reads a job description into areas, coverage and interview questions (nothing saved yet). */
export async function aiJdPlanAction(input: unknown) {
  return authed(async (user) => {
    const { jd } = z.object({ jd: z.string().trim().min(30, "请粘贴完整的岗位描述（至少 30 字）").max(8000, "岗位描述最多 8,000 字") }).parse(input);
    return analyseJobDescription(user.id, jd);
  });
}

/** Creates the plan (and the drafts of the suggested questions) from a reviewed analysis. */
export async function createJdPlanAction(input: unknown) {
  return authed(async (user) => {
    const data = planInput
      .omit({ topicIds: true })
      .extend({
        topics: z.array(z.string().trim().min(1).max(50)).min(1, "至少保留一个领域").max(20),
        questions: z.array(draftQuestion).max(8).default([]),
        model: z.string().max(100).default(""),
      })
      .parse(input);
    const res = await createPlanFromJd(user.id, data);
    revalidatePath("/", "layout");
    return res;
  });
}

export async function acceptDraftAction(draftId: string, version: number, edited: unknown) {
  return authed(async (user) => {
    const res = await withUser(user.id, (tx) => acceptDraft(tx, user.id, z.uuid().parse(draftId), z.number().int().parse(version), edited));
    revalidatePath("/", "layout");
    return res;
  });
}

export async function discardDraftAction(draftId: string, version: number) {
  return authed(async (user) => {
    await withUser(user.id, (tx) => discardDraft(tx, z.uuid().parse(draftId), z.number().int().parse(version)));
    revalidatePath("/manage/ai");
  });
}
