import type { TourDef } from "./components/tour";

/**
 * The first-run guides, a part of the app each: each shows the first time that part is used
 * (never all at once), and each step only where its target is on screen, so a phone and a desktop
 * each get their own (a step marked `only` is for that kind of screen).
 */

export const TODAY_TOUR: TourDef = {
  id: "today",
  steps: [
    {
      target: "today-glass",
      only: "mobile",
      title: "今日之杯",
      body: "每学一次（自评一道题、复习一张卡片、考试答一题），杯里的水就涨一点，灌满就是完成了今天的目标。长按它可以速览今天。",
    },
    { target: "side-today", only: "desktop", title: "今日之杯", body: "侧栏里的小杯子跟着今天的学习涨水，旁边是今天的进度。达到目标会得积分，金币会飞进「积分与商城」。" },
    { target: "today-stats", title: "今天要做的", body: "到期待复习的题、今天还能学的新题、已经自评的次数，一眼看清。" },
    { target: "start", title: "从这里开始", body: "选一个时长就能开始今天的复习；也可以按专题、标签、题型自由练习。" },
    { target: "goal", title: "每日目标与连续", body: "达到每日目标得积分，连续学习有里程碑奖励。漏学一天时，休息卡会帮你保住连续。" },
    { target: "search", only: "desktop", title: "随时搜索", body: "按 ⌘K（Windows 上是 Ctrl K）搜索题目、知识点和页面，也能直接跳转。" },
    { target: "search-m", only: "mobile", title: "随时搜索", body: "搜索题目、知识点和页面，也能直接跳转。" },
  ],
};

export const CALENDAR_TOUR: TourDef = {
  id: "calendar",
  after: "today",
  steps: [
    {
      target: "calendar",
      title: "拾光日历",
      body: "每天学了多少，日历里就长出什么：发芽、达标、开花。连着学习的日子连成一条田垄，一整周都学了，那一行会亮起暖光。",
    },
    { target: "calendar-legend", title: "看懂图例", body: "点一下（或把鼠标移到）图例上，能看到每个阶段要学多少次。" },
    { target: "garden-share", title: "分享拾光花园", body: "把一个月的日历做成卡片分享，每月第一次分享得 2 积分。" },
  ],
};

export const DOCK_TOUR: TourDef = {
  id: "dock",
  steps: [
    {
      target: "tool-dock",
      only: "mobile",
      title: "快捷工具",
      body: "点一下，工具会沿着弧线展开；也可以按住它，直接滑到想用的工具上再松手。回到顶部、继续练习、字号、搜索、深浅色都在这里。用不上时可以收起，在设置里还能打开。",
    },
  ],
};

export const PRACTICE_TOUR: TourDef = {
  id: "practice",
  steps: [
    { target: "practice-progress", title: "练习进度", body: "这里是做到第几题。左上角可以暂停退出，下次从这里接着练。" },
    { target: "practice-action", title: "作答，再看答案", body: "先在心里（或写下来）回答，再查看参考答案；选择题、判断题提交后会自动判分。" },
  ],
};

export const RATE_TOUR: TourDef = {
  id: "rate",
  after: "practice",
  steps: [
    {
      target: "rate",
      only: "mobile",
      title: "诚实自评",
      body: "看完答案，选「忘记 / 模糊 / 熟悉」，也可以在按钮上左滑、上滑、右滑来选。它决定这道题下次什么时候再出现。",
    },
    { target: "rate", only: "desktop", title: "诚实自评", body: "看完答案，选「忘记 / 模糊 / 熟悉」，或按 1 / 2 / 3。它决定这道题下次什么时候再出现。" },
  ],
};

export const SHOP_TOUR: TourDef = {
  id: "shop",
  steps: [
    { target: "points-balance", title: "积分", body: "学习、分享、投稿都会攒积分。到账的那一刻会有提示，金币会飞进今日之杯。" },
    { target: "points-rules", title: "怎么获得积分", body: "每日目标、当天开花、晴朗一周、连续学习……规则都在这里。" },
    { target: "shop-list", title: "兑换装扮", body: "时光杯、日历植物、卡片主题、头像框，兑换前都可以先预览；买到的会摆进收藏柜。" },
    { target: "points-ledger", title: "积分明细", body: "每一笔收入和支出，都能按时间、收支筛选查看。" },
  ],
};
