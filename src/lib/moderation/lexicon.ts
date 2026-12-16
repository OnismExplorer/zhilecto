/**
 * 内置词库：法规（《网络信息内容生态治理规定》第六、七条）列出的违法与不良信息中，界定明确、
 * 在面试学习场景里几乎不会误伤的部分。
 *
 * - 不收录单字和面试里的常用技术词（注入、爆破、木马、肉鸡、kill、执行、垃圾回收……），
 *   宁可漏，不误伤正常的题解；漏掉的由举报、人工审核和管理员词库补上。
 * - 涉政、宗教、民族等类别的界定随时间变化，没有公开的权威词表，这里不内置；
 *   由管理员在后台「社区审核 → 词库」导入（可选用商用内容安全服务或自行维护的词表）。
 *
 * action：block 拦截（不允许提交）；mask 打码（替换为 *）；review 先审后发（人工审核后公开）。
 */

export type ModerationAction = "block" | "mask" | "review";

export const CATEGORIES = {
  politics: "涉政敏感",
  porn: "色情低俗",
  gambling: "赌博",
  drugs: "毒品",
  weapons: "枪支爆炸物",
  fraud: "诈骗与违法交易",
  terror: "暴恐",
  selfharm: "自残自杀",
  abuse: "辱骂攻击",
  ads: "广告引流",
  contact: "联系方式",
  link: "站外链接",
  other: "其他违规",
} as const;
export type Category = keyof typeof CATEGORIES;
export const isCategory = (v: unknown): v is Category => typeof v === "string" && Object.hasOwn(CATEGORIES, v);

export type Term = { term: string; category: Category; action: ModerationAction };

const list = (category: Category, action: ModerationAction, terms: string) =>
  terms
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => ({ term, category, action }));

export const BUILTIN_TERMS: Term[] = [
  ...list(
    "porn",
    "block",
    "约炮 一夜情 援交 裸聊 色情网站 黄色网站 黄网 成人视频 看片网址 招嫖 卖淫 嫖娼 楼凤 外围女 包夜服务 性服务 迷奸 迷药 偷拍视频 萝莉福利 福利姬 av女优 无码视频",
  ),
  ...list("gambling", "block", "网络赌博 赌博网站 网赌 博彩网站 百家乐 时时彩 六合彩 赌球 真人荷官 菠菜网 线上赌场 网上赌场 下注网址 彩票内幕 稳赚不赔"),
  ...list("drugs", "block", "冰毒 海洛因 摇头丸 K粉 麻古 可卡因 买大麻 卖大麻 大麻出售 制毒 神仙水 笑气出售 卖毒品 贩毒 吸毒工具"),
  ...list("weapons", "block", "出售枪支 买枪 卖枪 仿真枪出售 气枪出售 猎枪出售 枪支弹药 自制炸药 炸药配方 雷管出售 土制炸弹 管制刀具出售"),
  ...list(
    "fraud",
    "block",
    "代考 替考 枪手代考 代写论文 刷单返利 兼职刷单 办假证 假文凭 出售身份证 买卖身份证 出售银行卡 收购银行卡 出租银行卡 实名手机卡出售 信用卡套现 网贷秒下 黑户贷款 裸贷 代开发票 黑客接单 盗号 社工库 查开房 查户籍 出售个人信息 公民信息出售 面试包过 包过offer",
  ),
  ...list("terror", "block", "恐怖袭击教程 制造炸弹 人体炸弹 圣战招募 斩首视频 炸学校 炸地铁"),
  ...list("selfharm", "block", "自杀方法 怎么自杀 教你自杀 割腕教程 烧炭自杀 安乐死药出售"),
  ...list(
    "abuse",
    "mask",
    "傻逼 傻b 傻比 煞笔 沙比 脑残 智障 弱智 狗东西 去死吧 你妈的 他妈的 尼玛的 操你 草你妈 曹尼玛 贱人 婊子 杂种 畜生 王八蛋 狗日的 cnm nmsl tmd fuck fucking shit bitch asshole",
  ),
  ...list("ads", "block", "加我微信 加微信 加我vx 加vx 加v信 加我qq 加qq群 扫码进群 扫码加群 私信我领取 私聊领取 付费内推 内推收费 刷题群 资料群 优惠券 返现 招代理"),
  ...list("fraud", "review", "洗钱 套现 高利贷"),
];
