import { z } from "zod";

/** 简历深挖, shared by the pages and the server. */
export const RESUME_MAX = 20_000;
/** What a conversation is about, as given to the model. */
export const MATERIAL_MAX = 8000;
export const MAX_RESUMES = 10;
export const MAX_PROJECTS = 12;
export const MAX_TALKS = 500;
/** Questions of a conversation. */
export const DEPTHS = [5, 8, 12] as const;
/** Where kept questions go. */
export const PROJECT_TOPIC = "项目经历";

export const projectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  summary: z.string().trim().max(200),
  /** The résumé's own words about it. */
  detail: z.string().trim().max(2500),
});
export type ResumeProject = z.output<typeof projectSchema>;

export const turnSchema = z.object({
  prompt: z.string().min(1).max(500),
  /** Digs into the answer before it, or turns to something new. */
  dig: z.boolean(),
  /** A word on the answer before it. */
  remark: z.string().max(300),
  answer: z.string().max(20_000),
  status: z.enum(["pending", "answered", "skipped"]),
});
export type Turn = z.output<typeof turnSchema>;

export const reportSchema = z.object({
  summary: z.string().max(600),
  strengths: z.array(z.string().max(200)).max(5),
  gaps: z.array(z.string().max(200)).max(6),
  /** What the résumé says that does not hold up when asked about. */
  risks: z.array(z.string().max(200)).max(5),
  /** By question number: what a good answer covers, and one made from what was said. */
  answers: z.array(z.object({ n: z.number().int().min(1), points: z.string().max(2000), answer: z.string().max(5000) })).max(20),
  /** The question draft made from it. */
  draft: z.uuid().nullish(),
});
export type TalkReport = z.output<typeof reportSchema>;

export type Resume = { id: string; name: string; content: string; projects: ResumeProject[]; createdAt: Date; updatedAt: Date };
export type Talk = {
  id: string;
  resumeId: string | null;
  jobId: string | null;
  title: string;
  depth: number;
  turns: Turn[];
  report: TalkReport | null;
  status: "active" | "completed";
  createdAt: Date;
  endedAt: Date | null;
};

export const answered = (turns: Turn[]) => turns.filter((t) => t.status === "answered").length;

/**
 * Without phone numbers, mail addresses and ID numbers: the model has no use for them. (Written
 * without lookbehind, which older Safari cannot parse.)
 */
export function hideContacts(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "［邮箱］")
    .replace(/(^|\D)[1-9]\d{16}[\dXx](?!\d)/g, "$1［证件号］")
    .replace(/(^|[^\d.])(?:\+?86[-\s]?)?1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}(?!\d)/g, "$1［电话］")
    .replace(/((?:电话|手机|微信|QQ|Tel|Phone|Mobile|WeChat)\**\s*[:：]\s*\**)[+\w()（）-][+\w()（） -]{4,24}/gi, (_, label) => `${label}［联系方式］`);
}
