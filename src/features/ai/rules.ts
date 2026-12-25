/** What every drafting prompt says about questions, types and the existing topics and tags. */
export const RULES = `你在帮助用户整理自己的面试复习题库。用简体中文输出。
- 只依据用户提供的材料，不要编造材料里没有的经历或数据；材料不足时答案写成要点并保持简短。
- 题干是一个清楚的问题；核心要点用 Markdown 列表；完整答案用 Markdown，可含代码块。
- 不评判用户回答的对错，不宣称“掌握”。`;

export const existingTaxonomy = (topics: string[], tags: string[]) =>
  `已有专题：${topics.join("、") || "（无）"}\n已有标签：${tags.slice(0, 80).join("、") || "（无）"}\n优先复用已有专题和标签。`;

const TYPE_RULES: Record<string, string> = {
  essay: "问答题 type=essay：answer_md 为完整答案。",
  single: "单选题 type=single：options 给出 4 个选项（文字，不带 A/B 前缀），correct 为唯一正确选项的下标（从 0 开始），干扰项要合理；answer_md 写解析。",
  multiple: "多选题 type=multiple：options 给出 4–5 个选项，correct 为全部正确选项的下标；answer_md 写解析。",
  judge: "判断题 type=judge：题干是一句陈述，judge 为 true（正确）或 false（错误）；answer_md 写解析。",
  blank: "填空题 type=blank：题干中用 ___ 标出每个空，blanks 依次给出每个空可接受的答案（同义写法放同一个数组）；answer_md 写解析。",
};
export const typeRules = (types: string[]) =>
  `题型：只出以下题型，并尽量均衡搭配：\n${types.map((t) => `- ${TYPE_RULES[t]}`).join("\n")}\n不需要的字段可以省略。`;
