/**
 * 积分: what earns points and what they buy. Shared by the server (awards, redemptions) and the
 * pages (the shop, the rules), so both always agree.
 */

export const POINTS = {
  /** A contribution accepted into an official bank. */
  contribution: 20,
  /** The first accepted contribution, once. */
  firstContribution: 10,
  /** Reaching the day's goal. */
  goal: 2,
  /** A day in bloom (twice the goal), on top of the goal. */
  bloom: 1,
  /** A sunny week in the 拾光日历: every day Monday to Sunday studied. */
  sunnyWeek: 5,
  /** Sharing the weekly review, once a week. */
  weeklyShare: 2,
  /** Sharing a month of the 拾光日历 as a card, once a month. */
  gardenShare: 2,
  /** Finishing the week's 每周挑战 in its week (per direction), whatever the score. */
  weeklyChallenge: 3,
  /** Streak milestones, each once. */
  streak: { 7: 5, 30: 20, 100: 50 } as Record<number, number>,
};

export const EARN_RULES: { title: string; points: string; desc: string }[] = [
  { title: "投稿被收录", points: `+${POINTS.contribution}`, desc: `把自己整理的好题投稿到官方题库，管理员审核通过后获得；第一次被收录再加 ${POINTS.firstContribution}。` },
  { title: "完成每日目标", points: `+${POINTS.goal}`, desc: "每天达到自己设定的目标次数。" },
  { title: "当天开花", points: `+${POINTS.bloom}`, desc: "一天学到每日目标的两倍，拾光日历上会开出一朵花。" },
  { title: "晴朗一周", points: `+${POINTS.sunnyWeek}`, desc: "周一到周日每天都学了，日历上那一行亮起暖光。" },
  { title: "连续学习", points: "+5 / +20 / +50", desc: "连续 7 天、30 天、100 天时各一次。" },
  { title: "完成每周挑战", points: `+${POINTS.weeklyChallenge}`, desc: "在当周完成一次每周挑战（每个方向各一次），和对错无关。" },
  { title: "分享周报", points: `+${POINTS.weeklyShare}`, desc: "每周第一次分享上周回顾卡片。" },
  { title: "分享月度花园", points: `+${POINTS.gardenShare}`, desc: "把一个月的拾光日历做成卡片分享，每月一次。" },
  { title: "解锁成就", points: "+10", desc: "每个成就第一次解锁时，在「成就」里查看全部。" },
];

export type RewardKind = "rest_card" | "card_theme" | "avatar_frame" | "glass_skin" | "plant_kind";
/** What can be worn (one of each kind at a time). */
export type WearKind = Exclude<RewardKind, "rest_card">;
export type Reward = { id: string; kind: RewardKind; name: string; desc: string; price: number; value?: string };

export const REWARDS: Reward[] = [
  { id: "rest_card", kind: "rest_card", name: "休息卡", desc: "漏学一天时自动补上，连续不中断。最多存 5 张。", price: 30 },
  { id: "theme:dusk", kind: "card_theme", value: "dusk", name: "暮色卡片", desc: "分享卡片换上傍晚的暖金与晚霞。", price: 60 },
  { id: "theme:night", kind: "card_theme", value: "night", name: "夜雾卡片", desc: "分享卡片换上深夜的松林与月光。", price: 60 },
  { id: "frame:sun", kind: "avatar_frame", value: "sun", name: "晨光头像框", desc: "头像外一圈清晨的金色光晕。", price: 40 },
  { id: "frame:pine", kind: "avatar_frame", value: "pine", name: "松影头像框", desc: "头像外一圈松针般的深绿描边。", price: 40 },
  { id: "glass:tea", kind: "glass_skin", value: "tea", name: "茶汤时光杯", desc: "今日之杯盛一盏琥珀色的茶，灌满时浮起茶花。", price: 50 },
  { id: "glass:dusk", kind: "glass_skin", value: "dusk", name: "晚霞时光杯", desc: "杯里是从橘到紫的晚霞，水面泛着金光。", price: 50 },
  { id: "glass:galaxy", kind: "glass_skin", value: "galaxy", name: "星河时光杯", desc: "深蓝的夜色里，星星随着学习一颗颗亮起。", price: 70 },
  { id: "glass:sea", kind: "glass_skin", value: "sea", name: "海盐时光杯", desc: "清透的海水与细碎的浪花，气泡更多一些。", price: 50 },
  { id: "plant:bamboo", kind: "plant_kind", value: "bamboo", name: "修竹", desc: "拾光日历里长出一节节翠竹，开花的日子挂上竹叶上的露珠。", price: 60 },
  { id: "plant:plum", kind: "plant_kind", value: "plum", name: "寒梅", desc: "日历里长出梅枝，开花的日子绽放红梅。", price: 60 },
  { id: "plant:sakura", kind: "plant_kind", value: "sakura", name: "樱", desc: "日历里长出樱树，开花的日子落满粉色的樱花。", price: 60 },
];

export const rewardById = (id: string) => REWARDS.find((r) => r.id === id) ?? null;
export const CARD_THEMES = ["", "dusk", "night"] as const;
export const AVATAR_FRAMES = ["", "sun", "pine"] as const;
export const GLASS_SKINS = ["", "tea", "dusk", "galaxy", "sea"] as const;
export const PLANT_KINDS = ["", "bamboo", "plum", "sakura"] as const;
export type CardTheme = (typeof CARD_THEMES)[number];
export type AvatarFrame = (typeof AVATAR_FRAMES)[number];
export type GlassSkin = (typeof GLASS_SKINS)[number];
export type PlantKind = (typeof PLANT_KINDS)[number];

/** Per wearable kind: the values it can take, its profile column and the unlock id prefix. */
export const WEARABLES: Record<WearKind, { values: readonly string[]; column: string; prefix: string }> = {
  card_theme: { values: CARD_THEMES, column: "card_theme", prefix: "theme" },
  avatar_frame: { values: AVATAR_FRAMES, column: "avatar_frame", prefix: "frame" },
  glass_skin: { values: GLASS_SKINS, column: "glass_skin", prefix: "glass" },
  plant_kind: { values: PLANT_KINDS, column: "plant_kind", prefix: "plant" },
};
export const WEAR_KINDS = Object.keys(WEARABLES) as WearKind[];
