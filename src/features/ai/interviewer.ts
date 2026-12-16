import "server-only";
import { z } from "zod";
import { ActionFailure } from "@/lib/action";
import { withUser } from "@/lib/db";
import type { Followup, FollowupFeedback } from "@/features/interview/service";
import { aiEnabled, generate } from "./client";
import { reserveAiUsage } from "./service";

/**
 * The AI interviewer of a mock interview: after an answer it either asks one follow-up that
 * digs where the answer was vague or stopped short (as a real interviewer would), or lets the
 * question rest; at the end of a question it sums up how it went. Simplified Chinese, no scores.
 */

const ROLE = `你是一位严谨而友善的技术面试官，正在进行一场模拟面试。用简体中文。
- 只依据题目、参考要点与候选人的回答，不编造候选人没说过的内容。
- 不直接给出答案，不打分，不说“完全正确/错误”这类定论。`;

type Context = { prompt: string; keyPointsMd: string; answerMd: string; transcript: string; followups: Followup[] };

const transcript = (c: Context) =>
  [
    `<question>\n${c.prompt}\n</question>`,
    `<reference_key_points>\n${c.keyPointsMd || "（无）"}\n</reference_key_points>`,
    `<reference_answer>\n${c.answerMd.slice(0, 6000)}\n</reference_answer>`,
    `<candidate_answer>\n${c.transcript.trim() || "（没有文字，只有录音）"}\n</candidate_answer>`,
    ...c.followups.map((f, i) => `<followup n="${i + 1}">\n面试官：${f.prompt}\n候选人：${f.status === "skipped" ? "（跳过）" : f.answer.trim() || "（没有回答）"}\n</followup>`),
  ].join("\n");

const nextOutput = z.object({
  remark: z.string().min(1).max(120),
  followup: z.string().min(4).max(300).nullable(),
});
const feedbackOutput = z.object({
  summary: z.string().min(1).max(300),
  strengths: z.array(z.string().min(1).max(120)).max(4),
  gaps: z.array(z.string().min(1).max(120)).max(4),
  suggested: z.enum(["again", "hard", "good"]),
});

async function reserve(userId: string) {
  if (!(await aiEnabled(userId))) throw new ActionFailure("VALIDATION", "AI 追问需要可用的模型：请先配置自己的模型，或申请共享模型。");
  await withUser(userId, reserveAiUsage);
}

/** One follow-up (or none when the answer needs no more probing), with a word on the last answer. */
export async function nextFollowup(userId: string, c: Context) {
  await reserve(userId);
  const { data } = await generate(
    `${ROLE}\n任务：读完候选人对这道题的回答（以及之前的追问），像真实面试官那样决定是否追问。
- 追问一个具体的问题：针对回答里含糊、遗漏或值得深挖的地方（原理、边界情况、取舍、实际经验），由浅入深，不重复已问过的。
- 回答已经完整、或候选人明显不了解（再问无益）时，followup 返回 null。
- remark 是对候选人上一段回答的一句简短点评（指出做得好的一点或需要补充的方向），不超过 40 字。`,
    transcript(c),
    nextOutput,
    userId,
  );
  return data;
}

/** How the question went, follow-ups included: a summary, strengths, gaps and a suggested self-rating. */
export async function followupFeedback(userId: string, c: Context): Promise<FollowupFeedback> {
  await reserve(userId);
  const { data } = await generate(
    `${ROLE}\n任务：这道题（含追问）问完了。给出简短的面试反馈：
- summary：一两句话总结表现。
- strengths：做得好的地方（最多 4 条，每条一句）。
- gaps：遗漏或需要加强的地方，对照参考要点具体说明（最多 4 条）。
- suggested：建议的自评，熟练掌握为 good，部分掌握为 hard，基本不会为 again。`,
    transcript(c),
    feedbackOutput,
    userId,
  );
  return data;
}
