<p align="center">
  <img src="public/brand/zhilecto-logo.png" alt="知拾" width="120" />
</p>

<h1 align="center">知拾 Zhilecto</h1>

<p align="center">拾起点滴，积累成知 —— 个人面试题库与知识复习</p>

知拾是一个刷题与知识巩固网站：在电脑上整理题目与知识笔记，在手机上利用碎片时间完成短练习。核心体验是 **整理内容 → 尝试回答 → 查看要点 → 自评掌握程度 → 安排再次复习**。

产品目标与验收标准见 [GOAL.md](GOAL.md)，实际验证记录见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

编程判题可选择 [项目自带 Docker 执行器](docs/JUDGE.md#本地服务与自动回退) 或 [免费自部署 Judge0 CE](docs/JUDGE0-LOCAL.md)，两者的安装与接入步骤分别见对应教程。

题目支持独立标题与 Markdown 题干；编程题可配置公开样例、隐藏用例（表格分页管理，支持导入 / 导出 `.in` / `.out` 文件或 ZIP，可由 AI 根据题干编写 5–50 个用例，可在浏览器或判题服务上运行任意语言的参考解答生成期望输出）、ACM / OI 判分、**自定义判题程序**（JavaScript / Python，适合多解与浮点误差）及时间 / 内存限制，见 [编程题编辑与升级说明](docs/CODING-QUESTIONS.md)。`npm run dev` 会先应用数据库迁移；升级已有部署请先运行 `npm run db:migrate`。

## 功能

AI 模型支持 Anthropic、OpenAI Chat / Responses、OpenAI 兼容接口和 Gemini，可网页配置个人模型、审批管理员共享模型，管理员在后台（`/admin`）管理用户、**角色与权限**、邀请注册、公告与操作日志，并切换私人部署 / 公用系统（公用系统开放邮箱注册），详见 [AI 模型与部署模式](docs/AI-MODEL-SETTINGS.md)。

| 模块 | 能力 |
| --- | --- |
| 今日 | 问候、**每日目标环与连续天数**（**休息卡**：每周一发 1 张、最多存 2 张，漏学的日子自动用卡补上，连续不中断，热力图上以斜纹标出）；需要处理的事项（进行中的考试、错题、到期卡片）；继续上次练习、3 / 5 / 15 分钟入口与混合题型；学习计划进度与快捷入口 |
| 分享卡片 | 「今日」侧栏的**上周回顾**（7 天学习柱、主攻专题），一键生成水彩风格的**周报卡片**（生成链接后右下角印上带知拾标志的**二维码**，扫码直达）：保存图片、复制带邀请文案的链接或调用系统分享；对方打开 `/c/<链接>` 无需登录即可看到卡片与「我也来试试」；同一周只有一个链接，可随时停止分享（链接立即失效）；卡片只包含快照，不暴露账号其他内容；练习总结与考试结果页有「**分享成果**」，生成练习卡（题数、熟悉、正确率、专题、用时）或考试卡（百分制得分、答对题数、专题），邀请文案如「我在知拾的『…』中拿到了 86 分，你也来试试吧~」 |
| 我的 / 导航 | 手机底栏 今日 / 题库 / 考试 / 知识 / 我的；**学习热力图**与全部功能入口；**Ctrl / ⌘ K 全局搜索**（题目、知识点、专题、标签与快捷操作） |
| 提醒 | 每日固定时间的 **浏览器通知提醒**（有到期题或目标未完成时），按设备开启，可发送测试通知；有到期题时通知就是「**今天这一题**」：显示最久未复习的一道问答题，点「想起来了」直接记下自评（再弹一条「下次在 N 天后复习」），点「没想起来，看答案」记下后打开题目并展开答案 |
| 题库 | 增改查、归档与恢复、收藏；**六种题型**：单选、多选、判断、填空（可不区分答案顺序）、问答、编程，选项支持 Markdown 与代码高亮；中文多关键词搜索（分词 + 相关度排序 + 高亮）；专题、标签、题型、掌握程度、收藏、错题、学习计划筛选（手机上为筛选面板）；**批量**练习 / 改专题 / 加减标签 / 收藏 / 归档；详情页默认隐藏答案、一键“练这道题”；**历史版本**：每次修改前的内容都会保留（十分钟内的连续修改算一次，最多 50 个），逐字标出改动，可一键恢复 |
| 专题与标签 | 「管理 → 专题 / 标签」专门页面：搜索、按使用量排序、新建、改名（改成已有名称即合并）、合并、删除；**专题可嵌套 4 层**（如 前端 › React › Hooks，树状显示、可折叠，按上级专题筛选、练习、考试、学习计划时包含子专题）；**多选批量**改颜色、合并、移动、删除，一键**清理未使用**的专题 / 标签（含归档内容在内都没有引用的）；**颜色**（10 种精选色，或用**取色盘**自定义任意颜色：色轮、明度、HEX / RGB 输入、搭配建议、吸管、最近使用；自定义颜色在浅色 / 深色主题下自动调整明度保证可读）与 **说明**；管理页每页 10 个（树状视图按顶层专题分页）；详情页显示掌握情况、题目与知识点并可直接练习或跳到题库 / 知识库的全部内容。编辑题目或知识点时填写新的专题 / 标签会自动创建，之后再到管理页配置；题目、知识点与练习页按配置的颜色显示 |
| 知识库 | Markdown 编辑与预览（可粘贴 / 拖入图片）、一句话总结、目录、关联题目、收藏；**`[[` 链接其他知识点**并显示反向链接；练习或考查关联题目；**知识卡片**（独立复习安排）与 **3 分钟速览**；同样有**历史版本** |
| 练习 | **按计划复习**（到期题 + 当日新题，显示真实可做数量）或 **自由练习**（任选题型、专题（含子专题）、标签、难度，可只练收藏或错题本，1–50 道，薄弱优先或随机，实时显示可选数量，不受到期与新题上限限制；常用组合可**保存并一键套用**）；多种题型混合（移动设备默认不选编程题并提示）；单选、判断 **点选即提交**；作答后有**即时反馈动效**（答对：对勾描绘、火花迸发、连对计数；答错：正确选项同样以绿色标出、轻柔抖动与安慰语）；客观题（单选、多选、判断、填空）服务端即时判分并**按结果自动记录掌握程度**（全对「熟悉」、至少一半「模糊」、其余「不会」），无需自评；问答题看参考答案与要点后自评，可用 **AI 评测**（百分制 + 建议熟练度）；选项每次乱序，作答后恢复原始顺序，字母与解析一致（可设置保持选项顺序，含「以上都对」等选项时自动保持）；顶部正计时；**林间专注**：顶栏一键打开环境声（细雨、林风、溪流，均在浏览器中用 Web Audio 实时合成，无音频文件）与音量，以及 15 / 25 / 45 分钟专注计时（到时轻响两声并提醒休息）；自评后可 **撤销**（15 分钟内）；作答后停在结果页，可「下一题」或「上一题」回顾本次已完成的题（只读，键盘 ← / →，**手机上左右滑动**）；答错后可用 **AI 分析错因**（错在哪、可能的误区、正确思路）并**举一反三**生成相似题（进入待确认草稿）；问答题可以**先默写一遍**，揭晓时**默写对照**逐条标出写到、提到一部分与没写到的要点，并给出建议评分（按字词比对，自评仍由自己决定）；手机上可在评分栏**滑动自评**（← 不会 · ↑ 模糊 · 熟悉 →，跟手、越过阈值轻震，松手确认）；揭晓答案后可写**我的笔记**（与参考答案分开，题目详情页同样显示）；跳过、暂停与继续、练习中查看关联知识；结束后立即重练错题。**编程题**：带高亮与补全的编辑器，任选语言，运行样例与提交次数不限，按判题结果自动记录掌握程度；未配置判题服务时 JavaScript / TypeScript / Python 在浏览器中判题 |
| 考试 | 专题 / 知识点 / 标签 / 题型 / 难度 / 错题本 / 收藏自由组合；作答时不显示对错，**倒计时**（最后一分钟动画提醒，到时自动交卷，截止时间由服务器强制）、答题卡与标记、自动保存；**按题型设置分值**、百分制得分、载入历史配置；交卷后得分、按题型 / 专题分布、逐题解析与复盘、再考一次 |
| 错题本 | 答错自动收录，连续答对 2 次视为掌握；按专题分组、错题练习、错题组卷 |
| 结果报告 | 正确率环形动画、答对 / 部分正确 / 答错 / 用时，按正确率给出鼓励语与庆祝动效；**专题与标签掌握情况**（按正确率的流动进度条，点击后从该行展开弹窗，列出关联知识点并可「查看」，以及这一组的错题）；点击错题回到**本次的错题回顾**（练习：只看做错的题；考试：逐题解析切换到错题并定位） |
| 知识图谱 | 类 Obsidian 的力导向关系图（专题、子专题、知识点、标签、题目；**布局在 Web Worker 中计算**，几千个节点也不阻塞页面，大图自动简化绘制），缩放 / 拖拽 / 双指缩放、悬停高亮与流动粒子、搜索飞到节点、专题 → 知识点 → 题目逐级下钻，列表视图替代；**会生长的知识地图**：放大后每道题是一株植物（熟悉是小松树、模糊是新芽、不会和未学是种子），到期未复习的变成金褐色，专题领地的水彩浓淡随掌握程度变化；**年度回放**用约 12 秒回放近一年每道题的状态变化（可暂停、拖动到任意一天，减少动态效果时按月跳转） |
| 复习算法 | 固定间隔（默认，可自定义各级间隔）或 **FSRS-4.5** 记忆模型（目标记忆率、最长间隔），可用自己的复习记录 **校准个人参数** |
| 学习计划 / 概览 | 按目标岗位、日期和专题组织计划，每日目标与覆盖进度；**粘贴岗位描述（JD）由 AI 拆出需要准备的领域**，对照题库显示覆盖与缺口，勾选后创建计划（缺少的专题自动新建），建议的面试题进入待确认草稿；**未来 30 天复习量**预测（题目与知识卡片、逾期、新题学完所需天数）；学习热力图、客观题正确率（按题型）、考试成绩趋势、薄弱专题、近 14 天自评分布、近期最常不会的题 |
| 模拟面试 | 一次一题、可限时；语音作答（浏览器录音，支持时自动生成文字稿）或文字作答；**AI 面试官追问**（配置模型后可选）：答完一题，AI 根据回答点评一句并追问最多两轮（针对含糊或遗漏处，回答已完整时不追问），追问以对话形式逐字呈现，可口述或输入作答、也可跳过，最后给出本题表现（总结、做得好、可以补上、建议自评）；结束后回放并自评（追问与表现一并显示，建议评分标在按钮上），自评计入复习安排 |
| 导入导出 | CSV / **Excel** / **Anki 牌组（.apkg）** 题库（行号级错误、三种重复处理，预览可筛选、搜索、分页）；单篇或 **批量 Markdown / 含图片的 ZIP**；Excel、CSV、Markdown 导出 |
| 备份 | **含附件的 ZIP 完整备份**；恢复到空账号（逐表核对）或 **合并到已有内容**（跳过 / 覆盖 / 保留两份）；旧版 JSON 备份仍可恢复 |
| 附件 | 图片与录音、空间用量与引用位置；**外链图片转存为附件**（防 SSRF） |
| 离线 | 可安装（PWA）；**随手收题**：安装后出现在手机系统的「分享」菜单里，在任何 App 中选中文字或链接分享给知拾，就能一键录成题目或记成知识点（表单已预填内容与来源链接）；把题包下载到设备，**断网练习**，联网后自动同步自评（冲突不覆盖） |
| 共享题库 | 只读公开链接、邀请协作者编辑、**订阅**他人题库（复制到私人题库并同步更新，本地改动不被覆盖） |
| 官方题库与首次使用 | 管理员把自己的题库设为**官方题库**并标注方向，列入「共享题库 → **题库广场**」，所有用户一键加入；加入后题目进入自己的题库，**官方更新时自动同步**（打开今日或题库时；本地改过的题不覆盖）；官方题库的普通成员互相不可见。**新用户首次使用**（题库为空）时按方向挑选官方题库一键加入，也可导入或自己录题；`npm run db:seed-official` 用示例题生成三套入门官方题库 |
| 投稿与积分 | 在自己的题目页「**投稿到官方题库**」（题目当时内容的快照，附给审核者的话）；管理员在「管理 → **投稿审核**」查看要点与答案、相似题提示，收录（进入官方题库并注明贡献者，已加入的用户自动同步）或附原因退回；「我的投稿」查看状态并可撤回。**积分**：投稿被收录 +20（第一次再 +10）、完成每日目标 +1、连续 7 / 30 / 100 天 +5 / +20 / +50、每周分享周报 +2，每件事只记一次；**积分商城**兑换休息卡（最多 5 张）、分享卡主题（暮色、夜雾）与头像框（晨光、松影），主题与头像框可随时换上或取下 |
| AI 助手 | 拆题（可同时生成问答、单选、多选、判断、填空题）、自动分类、面试追问、举一反三、错因分析、岗位描述生成学习计划、编程题测试用例；结果先进入 **待确认草稿**，修改并确认后才写入题库 |
| 账号 | 邮箱密码登录；公用系统下**邮箱注册**（配置发信后须先验证邮箱）；**忘记密码**时通过邮件链接重置（30 分钟有效、一次性，其他设备随之退出）；**GitHub 登录 / 注册**与绑定；会话过期保留草稿；登录限流存数据库；修改名称、**更换 / 绑定邮箱**（新邮箱点确认链接后生效，原邮箱收到通知）、**删除账号**；可选的**两步验证**（验证器 App 的 6 位动态码，或 10 个一次性恢复码；用密码、GitHub 或重置密码链接登录时都要输入，连续输错 5 次本次登录作废并通知本人；管理员可为丢失手机的用户关闭） |
| 后台 | **角色与权限（RBAC）**：内置「超级管理员」拥有全部权限，另可新建角色并勾选权限（查看 / 管理 / 删除用户、管理角色、邀请、公告、投稿审核、AI 模型、站点设置、操作日志、错误日志），一个账号可有多个角色；只能创建和分配自己拥有的权限，不能操作权限比自己多的账号，后台导航只显示有权限的页面，每个操作在服务端按权限重新校验。**邀请卡片**：生成邀请链接后一键生成带二维码（中间是知拾标志）的邀请图片。**公告**可设为不可关闭（一直显示到结束）。**操作日志**按新建 / 修改 / 删除三类分别设置保留时间（30 天至三年或永久，默认一年 / 一年 / 两年），定时任务自动清理 |
| 实时同步 | 一台设备上的修改会推送到同一账号其他打开的页面（Server-Sent Events） |
| 界面与动效 | 统一的输入框风格（聚焦时流动的渐变描边、光带扫过与光晕，出错时轻微抖动；搜索框图标随聚焦倾斜、可一键清除）；多选专题 / 标签处收进可搜索的折叠选择器；分页默认每页 10 条；自研组件与弹簧动效（下拉、对话框 / 手机底部抽屉、确认、通知、复选框、步进器、日期选择、分段控件等，均替换浏览器原生控件），页面切换过渡，遵循“减少动态效果” |
| 外观 | 浅色 / 深色 / 跟随系统；阅读设置（字号、行距、正文宽度、衬线字体、代码换行），按设备保存 |

## 技术栈

- **Next.js 16**（App Router、Server Actions、Turbopack）+ **React 19** + **TypeScript**；**Tailwind CSS 4**
- **数据源可选**：**PostgreSQL ≥ 15**、**MySQL 5.7 / 8.0** 或 **SQLite**（Node.js 内置 `node:sqlite`，零配置）
- 自研的小型 SQL 模板层（`src/lib/db/sql.ts`）：同一套查询编译到两种方言
- **Zod 4** 前后端共享校验；**react-markdown + remark-gfm + rehype-sanitize** 安全渲染
- **@anthropic-ai/sdk**（AI 助手，可选）；**fflate**（ZIP）；Excel 读写为无依赖实现
- **Vitest**（单元 / 两种数据库的集成与性能测试）+ **Playwright**（端到端）

### 安全模型

- **每条用户数据查询都显式按 `owner_id` 过滤。** 在 PostgreSQL 上另有第二层：应用角色 `zhilecto_app` 没有 `BYPASSRLS`，每个事务设置 `app.user_id`，所有业务表启用行级安全，跨用户关联由含 `owner_id` 的复合外键阻止。共享题库的跨用户访问由专门的 RLS 策略控制。
- 在 SQLite 上（没有 RLS）：写保护触发器拒绝写入不属于当前事务用户的行；同属关系由触发器校验。
- 每个 Server Action / Route Handler 都重新校验会话，不信任页面状态或请求体里的用户 ID。
- Markdown 不渲染原始 HTML；链接只允许 http(s) / mailto，图片只允许 https 或自己的附件。上传文件按内容识别类型，不接受 SVG。
- GitHub 登录使用 state + PKCE；不会按邮箱自动合并账号（避免抢占），已有账号请在设置中绑定。
- 两步验证密钥加密存储（AES-256-GCM，密钥同 `AI_CONFIG_SECRET`），恢复码只存哈希；每个验证码只能用一次，输错计入登录限流。
- 后台按权限控制：页面、操作和服务三层分别校验，服务在执行改动的同一事务里重新确认权限，角色收回后立即生效。
- 服务器代为下载外链图片时只连接公网地址（连接时校验 DNS 结果，重定向同样校验），并限制大小与时间。
- CSV 导出对 `= + - @` 开头的单元格做公式注入转义；私有页面不进入共享缓存。

## 本地开发

### 微信小程序

小程序项目在 `miniprogram/`。默认入口通过微信 `web-view` 直接加载知拾网站，继续使用网页的响应式布局、样式、动效和登录流程。网页在 web-view 里做不到的几件事交给原生页面：

| 网页入口（仅在小程序中显示） | 原生页面 | 作用 |
| --- | --- | --- |
| 登录页「微信快捷登录」 | `pages/login/index?mode=wechat` | 用已绑定的微信登录，再让 web-view 登录同一账号 |
| 账号与安全「绑定微信」 | `pages/wechat/index` | 绑定或解绑当前微信 |
| 备份与导出、导入页「从微信聊天选择文件」 | `pages/data/index` | 导出文件发送到聊天、从聊天选择文件导入或恢复 |
| 分享卡片「发给微信好友」 | `pages/share/index` | 把成果卡片转发到聊天，好友在小程序中打开 `/c/<token>` |

两侧的登录态通过一次性票据交接（`auth_handoffs`，60 秒有效、只能使用一次、只保存哈希）：网页打开原生页面时附带票据，原生页面换取自己的登录凭证；原生微信登录后，web-view 打开 `/api/miniprogram/web-session` 换取网页 Cookie，该地址只接受来自小程序 web-view 的请求。web-view 页面右上角「转发」分享当前正在看的网页。

`miniprogram/config.js` 的 `entry` 默认为 `"web"`。设为 `"native"` 时小程序直接进入原生页面（今日、题库、考试、知识、我的），可用于无法使用 web-view 的情况（例如个人主体小程序）或提交审核时提供原生体验。

1. 按下文安装依赖并运行 `npm run dev`。可以用 `npm run db:seed` 在本地开发库创建演示账号 `demo@zhilecto.app`，密码为 `zhilecto-demo`。
2. 用微信开发者工具导入 `miniprogram/`，填入有开发权限的小程序 AppID，后端服务选择「不使用云服务」。本机接口默认是 `http://127.0.0.1:3000`。如果开发端口不同，修改 `miniprogram/config.js` 的 `developmentOrigin`。仅在本地模拟器调试 HTTP 时，在自己的项目本地设置中关闭请求域名校验。
3. 使用现有知拾邮箱和密码登录。从「今日」开始练习，答完客观题并完成问答自评，再用同一账号打开网页版，在题目详情确认学习记录和下次复习时间。可在「考试」建卷，到交卷后查看解析，并在「我的 → 导入、导出与备份」预览后导入。

真机体验版和正式版在 `miniprogram/config.js` 中用 `apiOrigin` 指定知拾网站的 HTTPS 地址，并在微信公众平台验证该网站的业务域名。原生页面另需配置请求、上传和下载合法域名；web-view 中的网页会从 `https://res.wx.qq.com` 加载微信 JS-SDK 以打开原生页面。如需微信快捷登录，在服务端设置 `WECHAT_MINI_APP_ID` 和 `WECHAT_MINI_APP_SECRET`，执行数据库迁移并重启服务，再用已有知拾账号登录，在「账号与安全」（原生模式下为「我的」）中绑定微信。启用文件功能时，在微信公众平台按所使用的接口配置用户隐私保护指引。

### 1. 依赖

- Node.js ≥ 22.20.0（运行时与 Node 类型声明按 22.x 对齐；本轮在 22.20.0 验证，早期记录使用 24.22）
- 使用 PostgreSQL 时：PostgreSQL ≥ 15（开发验证使用 16.15）

### 2. 选择数据源

```bash
cp .env.example .env.local
```

**SQLite（默认，零配置）**：`.env.local` 中 `DATABASE_DRIVER=sqlite`，数据保存在 `SQLITE_PATH`（默认 `./data/zhilecto.db`）。

**PostgreSQL**：以超级用户执行一次 `sudo -u postgres psql -f db/bootstrap-local.sql`（创建两个角色和 dev / test / e2e 三个库），然后在 `.env.local` 中设置 `DATABASE_DRIVER=postgres`、`DATABASE_URL`、`DATABASE_ADMIN_URL`（示例已写在 `.env.example` 中）。

### 3. 安装、迁移与启动

```bash
npm ci
npm run db:migrate                     # 应用 db/migrations/<数据源>/*.sql
npm run user -- create --email you@example.com --password '至少8位密码' --name 你的名字
npm run db:seed                        # 可选：演示账号 demo@zhilecto.app / zhilecto-demo（28 道题含各题型、3 条知识点）
npm run dev                            # http://localhost:3000
```

```bash
npm run user -- list
npm run user -- reset-password --email you@example.com --password '新密码'   # 同时注销该账号所有会话
```

### 环境变量

`package-lock.json` 是依赖锁文件，应随依赖调整提交，不属于编译产物。日常安装使用 `npm ci`；确需增删或升级依赖时再用 `npm install`，并审查锁文件差异。`.next/`、`node_modules/`、测试产物、临时数据库和 IDE 配置由 `.gitignore` 排除。

| 变量 | 说明 |
| --- | --- |
| `PORT` | 网站监听端口，默认 `3000`；`npm run dev` / `npm start` 均支持从 `.env.local` 等 Next.js 环境文件读取；系统环境变量优先 |
| `DATABASE_DRIVER` | `sqlite`、`postgres` 或 `mysql`；未设置时按 `DATABASE_URL` 的协议推断，无连接串时使用 SQLite |
| `SQLITE_PATH` | SQLite 数据文件，默认 `./data/zhilecto.db`（备份时连同 `-wal` / `-shm` 一起复制，或使用应用内备份） |
| `DATABASE_URL` | PostgreSQL 或 MySQL 应用连接。PostgreSQL 应用角色必须没有 `BYPASSRLS`；MySQL 应用账号仅需目标库的 `SELECT`、`INSERT`、`UPDATE`、`DELETE` |
| `DATABASE_ADMIN_URL` | PostgreSQL 或 MySQL 的专用数据库管理连接，供迁移、命令行、登录页及服务端管理流程使用 |
| `DATABASE_MIGRATE_ON_START` | 容器部署可选。设为 `1` 时先应用数据库迁移，再开始监听端口 |
| `DATABASE_POOL_MAX` / `DATABASE_PREPARE` | 可选：连接池大小；使用事务模式连接池（PgBouncer、Supabase 6543）时 `DATABASE_PREPARE=false` |
| `APP_URL` | 对外访问地址（如 `https://zhilecto.example.com`），用于 GitHub 回调、分享链接与邮件中的链接 |
| `SMTP_URL` / `MAIL_FROM` | 可选：发信（如 `smtps://user:pass@smtp.example.com:465` 与 `知拾 <noreply@example.com>`），还需 `APP_URL`。配置后：登录页「忘记密码」通过邮件重置；邮箱注册须先点验证邮件中的链接，账号在验证后才创建（他人抢先填写你的邮箱不会占用它）。在「账号与安全」中更换邮箱（GitHub 隐私地址的账号可绑定真实邮箱）须先确认新邮箱；服务器错误增多时邮件提醒管理员。未配置时注册即登录，忘记密码由管理员重置，邮箱不能自助更换 |
| `ERROR_ALERT_THRESHOLD` | 可选：15 分钟内服务器错误达到这个数量时给所有管理员发邮件汇总（默认 10，`0` 关闭；需要发信配置）。每小时最多一封，多个应用进程只发一次；内容安全策略上报不计入 |
| `CSP_MODE` | 可选：页面内容安全策略 `enforce`（默认）/ `report-only` / `off`。每个请求生成新的 nonce，脚本只能由带 nonce 的脚本加载；被拦截的内容记录到「管理后台 → 错误日志」 |
| `BACKUP_DIR` / `BACKUP_KEEP` / `BACKUP_DATABASE_URL` | 可选：`npm run db:backup` 的目录（默认 `./backups`）、保留份数（默认 14），以及 PostgreSQL 的只读备份角色（见下文「数据库级备份」） |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 可选：开启 GitHub 登录。回调地址 `<APP_URL>/api/auth/github/callback` |
| `GITHUB_SIGNUP` | `open`（默认，首次登录自动注册）/ `allowlist`（只允许 `GITHUB_ALLOWED_LOGINS` 列出的账号）/ `off` |
| `AI_API_KEY` | 可选：Anthropic API 密钥，开启 AI 助手（也可用 `ANTHROPIC_API_KEY`）；`AI_MODEL` 默认 `claude-opus-5-5` |
| `ATTACHMENT_QUOTA_MB` | 可选：每个账号的附件空间，默认 500 |
| `COOKIE_SECURE` | 可选：生产环境默认 Secure Cookie；仅内网纯 HTTP 部署时设为 `false` |
| `PUSH_VAPID_PUBLIC_KEY` / `PUSH_VAPID_PRIVATE_KEY` / `PUSH_SUBJECT` | 可选：学习提醒（Web Push）。用 `npx tsx scripts/push-keys.ts` 生成；未设置时单实例会在 `data/vapid-keys.json` 自动创建，**多实例部署必须设置** |
| `REMINDERS_DISABLED` / `CRON_SECRET` | 可选：`REMINDERS_DISABLED=1` 关闭进程内的提醒调度（每 5 分钟）；改用外部定时任务时以 `Authorization: Bearer <CRON_SECRET>` 调用 `POST /api/cron/reminders`（同一次调用也检查是否需要发错误提醒，并清理超过保留时间的操作日志） |
| `JUDGE_PROVIDER` / `JUDGE_URL` / `JUDGE_TOKEN` | 可选：远程编程题判题服务（`http`），可用仓库提供的私有 Judge0 网关；见 [判题部署指南](docs/JUDGE.md) |
| `JUDGE_LOCAL_URL` / `JUDGE_LOCAL_TOKEN` | 可选：本机独立 Docker 判题服务；远程超时或故障时自动回退，也可仅启用本地判题。两者均未配置时，练习中的 JavaScript / TypeScript / Python 在浏览器中判题，其他语言自评 |
| `JUDGE_REMOTE_TIMEOUT_MS` / `JUDGE_LOCAL_TIMEOUT_MS` | 可选：远程 / 本地请求等待上限；启用本地回退时默认 8,000 / 180,000 毫秒 |

`.env.test` 与 `.env.e2e` 只包含本地测试库的默认口令，已提交到仓库；真实凭据不要提交。

## 脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` / `build` / `start` | 开发、生产构建、生产运行 |
| `npm run lint` / `typecheck` | ESLint；生成路由类型并用 TypeScript 7 执行 `tsc --noEmit`（`typescript` 指向 `@typescript/typescript6`，给 typescript-eslint 与 Next.js 用 6.0 的接口；TS 7 装在别名 `typescript-7` 下） |
| `npm test` | 单元测试（复习规则与 FSRS、校准、时区、CSV / Excel / Markdown、搜索分词、URL 与上传安全） |
| `npm run test:integration` | 数据库集成测试，**PostgreSQL 与 SQLite 各跑一遍**（隔离、事务与幂等、导入、备份合并、离线同步、共享题库等） |
| `npm run test:integration:mysql` | 在 MySQL 上跑同一套集成测试；通过 `TEST_MYSQL_URL` 和 `TEST_MYSQL_ADMIN_URL` 指向本机的 `zhilecto_test` 测试库 |
| `npm run test:e2e` / `test:e2e:sqlite` | Playwright 端到端（生产构建，3100 端口；GitHub 与 AI 使用本地模拟服务）；`E2E_BROWSERS=all` 另跑 Firefox 与 WebKit |
| `npm run test:perf` | 5,000 题 / 1,000 知识点的列表与搜索延迟基准（两种数据源） |
| `npm run db:migrate` / `db:seed` / `user` | 迁移、演示数据、账号管理 |
| `npm run judge:start` | 启动独立编程判题黑盒（需 `.env.judge.local`、私有测试用例目录与 Judge0 执行器，见 [指南](docs/JUDGE.md)） |
| `npm run judge:build` / `judge:local` / `judge:test` | 准备本地工具链镜像 / 启动独立本地判题服务 / 真实 Docker 验证；远程故障时可自动回退，无需公网 |
| `npm run ai-coding:worker` | AI 编程评测后台队列；编程题详情页支持提示词 / 源码两种提交与双指标报告，见 [配置指南](docs/AI-CODING-SETUP.md) |

首次运行端到端测试前安装浏览器：`npx playwright install chromium`（跨浏览器另加 `firefox webkit`）。

Windows 的 SQLite 端到端入口同样使用 `npm run test:e2e:sqlite`，可附加 `-- --project desktop` 等参数。如果已安装完整 Chromium、尚未安装 headless shell，可设置 `E2E_CHROMIUM_CHANNEL=chromium`。使用隔离容器时，可用 `TEST_DATABASE_PORT` 指定本机测试 PostgreSQL 的端口，不必修改已提交的测试配置；仅允许回环地址。

## 导入格式

- **题库（CSV / Excel）**：模板 [CSV](public/templates/zhilecto-questions-template.csv) / [Excel](public/templates/zhilecto-questions-template.xlsx)。列 `external_id, prompt, key_points_md, answer_md, topic, tags, difficulty, source_url, source_note`，以及题型列 `type, option_a…option_j, answer, blank_ordered, language, starter_code`（缺省为问答题）；`prompt` 必填，问答题需要 `answer_md`；标签用 `|` 分隔。`answer` 写法：单选 `B`、多选 `AC`、判断 `对` / `错`、填空同一空多种写法用 `|`、多个空用 `||`；`blank_ordered` 填 `否` 表示不区分顺序。CSV 为 UTF-8（可带 BOM）≤ 5 MB，Excel 读取第一个工作表 ≤ 10 MB，单次 ≤ 1,000 行。错误指出行号与列。
- **Anki 牌组（.apkg）**：在“导入 → 表格 / Anki”中选择 Anki 导出的牌组。基础笔记取正面 / 背面（或第一 / 第二个字段）为题干和答案，挖空笔记转为填空题，牌组名为专题，Anki 标签保留；HTML 转为 Markdown。支持 Anki 2.1 的各版本集合格式，≤ 10 MB、≤ 5,000 条笔记。
- **知识点之间的链接**：正文中输入 `[[` 可搜索并插入其他知识点的链接；手写的 `[[标题]]` 在保存时自动变为链接（标题唯一时）。
- **Markdown 知识点**：一个 `.md` 对应一条知识点，首个一级标题为标题，首段短文本作为一句话总结。可一次选择多个文件，或上传 ZIP（≤ 50 MB、≤ 200 篇）：相对路径图片与 Obsidian 的 `![[图片]]` 会转存为附件。
- 示例数据在 [fixtures/](fixtures/)（20 道问答题的 CSV 与 Excel、8 道各题型示例 `questions-types-sample.csv`、3 篇知识点）。

## 备份与恢复

- “管理 → 备份与导出 → 完整备份（ZIP）”从一致性快照导出 `backup.json`（`schema_version: 3`）与 `attachments/`：专题、标签、题目（含题型、选项与答案）、知识、关联、自评与重置记录、复习状态、知识卡片、学习计划、已结束的模拟面试与考试、错题本、偏好与复习算法设置，以及全部图片和录音。v1 / v2 备份仍可恢复。
- 不包含：认证数据（密码、会话、GitHub 绑定）、未结束的练习与进行中的考试、设备上的草稿与离线题包、未确认的 AI 草稿、共享题库本身（已复制到私人题库的题目照常包含）。
- ZIP 导出与恢复统一限制为 **600 MB**，覆盖默认 500 MB 附件空间及 50 MB JSON。导出前也检查恢复协议的 5,000 道题、1,000 条知识点、100,000 条题目自评与 100,000 条知识自评等上限；超限会明确拒绝下载并提示使用数据库级备份，避免交付无法恢复的文件。自定义更大附件配额不会自动提高备份上限。
- 大备份上传逐块限制总字节并写入临时文件；ZIP 解压在独立 Worker 中进行。下载先逐附件生成临时一致性快照，再按背压输出 ZIP（附件与 JSON 均不重压缩）；每进程同时接纳一个备份任务，下载取消或失败时清理临时文件，未读取的快照最多保留 10 分钟。部署需提供可写的系统临时目录及足够磁盘空间。
- **空账号**：校验后单事务写入，重新生成全部 ID，逐表核对数量，不一致整体回滚。**已有内容的账号**：题目按 external_id 或题干、知识点按标题匹配，重复项可跳过 / 覆盖 / 保留两份（保留现有学习记录），专题与标签按名称合并，相同附件只存一份。
- **数据库级备份**：`npm run db:backup`（`--dir`、`--keep` 可覆盖 `BACKUP_DIR` / `BACKUP_KEEP`）。SQLite 用 `VACUUM INTO` 在运行中取一致快照并 gzip；PostgreSQL 用 `pg_dump --format=custom`；MySQL 用 `mysqldump --single-transaction` 并 gzip。每份备份先校验（`integrity_check` / `pg_restore --list` / 结束标记）、以临时文件名写入、完成后再改名，最后只保留最新的若干份。密码经环境变量传给 `pg_dump` / `mysqldump`，不出现在进程列表里。
  - PostgreSQL 的所有业务表都强制行级安全（连表的所有者也受限），所以 `pg_dump` 需要一个可以绕过它的**只读**角色：`CREATE ROLE zhilecto_backup LOGIN PASSWORD '…' BYPASSRLS; GRANT pg_read_all_data TO zhilecto_backup;`（PostgreSQL 14+，`db/bootstrap-local.sql` 已包含），并设置 `BACKUP_DATABASE_URL`。
  - 定时执行：例如 cron `15 3 * * * cd /srv/zhilecto && npm run db:backup >> backups/backup.log 2>&1`。把备份目录同步到另一台机器或对象存储，才算真正的异地备份。
  - 恢复：PostgreSQL `createdb -O zhilecto_owner zhilecto && pg_restore -d zhilecto <文件>.dump`；SQLite 停止应用后 `gunzip -c <文件>.db.gz > data/zhilecto.db`（删掉旧的 `-wal` / `-shm`）；MySQL `gunzip -c <文件>.sql.gz | mysql <库名>`。

## 部署

知拾是一个 Node.js 应用 + 一个数据库，其余都是可选项。

1. **个人 / 小规模**：SQLite 即可，`DATABASE_DRIVER=sqlite`，把 `SQLITE_PATH` 放在持久化磁盘上。只运行 **一个** 应用进程（写入按进程串行化，实时推送在进程内）。
2. **托管 / 多实例**：PostgreSQL ≥ 15（自建、Supabase、Neon、RDS 等）。创建 schema 所有者与应用角色（参考 `db/bootstrap-local.sql`，强密码，应用角色不授予 `BYPASSRLS`）。多实例之间通过 `LISTEN/NOTIFY` 实时推送。
3. 设置环境变量，执行 `npm ci && npm run db:migrate && npm run build`，运行 `npm start`（`PORT` 可改端口），前置 HTTPS 反向代理并设置 `APP_URL`。反向代理需允许 `/api/events` 的长连接（SSE，已带 `X-Accel-Buffering: no`）。
4. 用 `npm run user -- create ...` 创建账号，或开启 GitHub 登录。
5. 运维：`GET /api/health` 在应用与数据库连接正常时返回 200（否则 503），Docker 镜像已据此配置 `HEALTHCHECK`，负载均衡也可用它探活。服务器处理请求时的错误与浏览器上报的内容安全策略拦截记录在「管理后台 → 错误日志」（保留 30 天），错误页显示的「错误编号」可以直接搜索；配置发信后，错误在短时间内明显增多会邮件提醒管理员（`ERROR_ALERT_THRESHOLD`）。经 HTTPS 访问时附带 HSTS。用 `npm run db:backup` 定时做数据库级备份。
6. 费用依赖：一台 Node.js 主机（+ 可选的 PostgreSQL 实例）。可选的第三方服务：GitHub OAuth（免费）、Anthropic API（按量计费，仅在使用 AI 助手时产生费用）。没有分析或追踪 SDK。
7. 持续集成：`.github/workflows/ci.yml` 在每个 PR 与 main 上的推送运行检查、单元 / 集成 / e2e 测试，并构建 Docker 镜像、启动容器（自动迁移）、确认健康检查通过；`.github/dependabot.yml` 每周一提出依赖更新（npm、GitHub Actions、Docker 基础镜像；次要与补丁版本合并为一个 PR，新版本发布满 7 天才提出）。

### 微信云托管 MySQL

选择 MySQL 5.7 或 8.0，在同一个应用数据库内创建两个专用账号。应用账号仅授予该库的读写权限。管理账号需要该库的读写、建表、建索引和创建触发器权限。若服务启用了二进制日志且拒绝创建触发器，需由数据库管理员开通云平台的触发器创建权限。

用根目录 `Dockerfile` 构建。云托管表单的端口填 `3000`，设置 `DATABASE_DRIVER=mysql`、`DATABASE_URL`、`DATABASE_ADMIN_URL`、`DATABASE_MIGRATE_ON_START=1` 和 `APP_URL`。使用控制台提供的 MySQL 内网地址，连接串里的用户名和密码按 URL 规则编码。首次启动成功后，在服务的云端调试终端执行 `node --import tsx scripts/user.ts create --email <邮箱> --password <密码>` 创建账号。

MySQL 8 默认用 `caching_sha2_password` 登录：不走 TLS 时，服务器没缓存密码（例如重启后）的那次登录需要先取服务器的 RSA 公钥。应用默认允许这样做（适合云托管内网）；不可信网络请改用 TLS，在连接串末尾加 `?ssl={"rejectUnauthorized":true}`，或用 `?allowPublicKeyRetrieval=false` 关闭。

MySQL 的账号数据按归属字段读取，通过写保护触发器和外键约束拦截越权写入。跨设备实时通知在同一应用实例内分发，可将云托管实例数上限设为 1。若需要使用附件上传，将 MySQL 的 `max_allowed_packet` 配置为能覆盖所需的单次上传大小。

## 目录结构

```text
db/migrations/{postgres,sqlite,mysql}/  # 三种数据源的 SQL 迁移
docs/VERIFICATION.md              # 验收与测试记录
fixtures/                         # 无私人信息的导入示例
public/sw.js                      # Service Worker（离线壳与静态资源，不缓存私有数据）
scripts/                          # migrate / user / seed-demo / build-templates
src/app/                          # 路由：(app) 带主导航；(focus) 专注模式（卡片、速览、面试）；practice；offline；s/[token] 公开分享
src/features/                     # questions / knowledge / practice / exams / wrongbook / graph / review / import-export /
                                  # attachments / offline / plans / insights / interview / banks / ai / auth / settings / taxonomy
src/lib/                          # db（驱动与 SQL 层）、auth（会话、GitHub）、review（固定间隔 / FSRS / 校准）、
                                  # search、realtime、safe-fetch、offline（IndexedDB）、validation、time、reading、
                                  # question-types（题型校验与判分）、metrics（正确率与鼓励语）、judge（判题接口）
tests/unit|integration|e2e|perf
```

## 已知限制

- 真实手机（iOS Safari、Android Chrome）与软键盘行为尚未在实体设备上验证；英文名称尚未完成商标与域名可用性核验。
- 复习算法只依据自评；FSRS 的个人校准是简化的梯度优化（留出 20% 的题目评估，至少约 150 次跨天复习才可用），不是官方 FSRS 优化器。
- GitHub 登录与 AI 助手的端到端测试使用本地模拟服务；在真实 GitHub / Anthropic 上的运行取决于部署配置，尚未在此环境验证。AI 生成内容可能有误，需要人工核对。
- 语音转文字由浏览器提供（Chrome / Edge / Safari 支持，Firefox 不支持，部分浏览器会把音频交给厂商处理）；没有时仍可录音和手动补充文字。
- 离线题包中的新题不计入每日新题上限；Service Worker 只在生产构建中注册。离线模式与录音只在 Chromium 中做过端到端验证。
- 附件存放在数据库中（每账号默认 500 MB）；备份下载和上传均使用临时文件，恢复仍需在内存中校验解压后的内容，单个任务受字节、文件数及超时限制。AI 限额按每小时 30 次请求任务计算，开始前原子预占，失败也计入，SDK 内部重试属于同一任务。
- 历史版本不包含在用户备份（ZIP）里，恢复备份后从空历史开始；数据库级备份包含它们。
- 邮件只在本地 SMTP 模拟服务上做过端到端测试；真实邮件服务商的送达率（垃圾邮件判定、SPF / DKIM）取决于发信域名的配置。
- SQLite 模式只适合单个应用进程；需要多实例或更高写入并发时请使用 PostgreSQL。
- 未配置判题服务时，编程题只有 JavaScript / TypeScript / Python 能在浏览器中判题（结果由作答者设备报告，只影响本人复习），其他语言自评（可用 AI 评测参考）；仓库提供远程 Judge0 判题网关和独立本地 Docker 判题服务，配置后可在远程故障时自动回退到本机（[部署指南](docs/JUDGE.md)）。需要按题目 UUID 准备用例目录；不支持函数签名题、交互题与 SQL 数据库题；考试因超时在服务器端自动交卷时不调用判题服务。这里本机指运行 Next.js 的电脑，浏览器 PWA 完全离线时不调用本地守护进程。
- AI 拆题生成的选择 / 判断 / 填空题需要人工核对答案（草稿中可直接修改选项与正确答案）。
- Anki 导入不包含图片与音频（保留为文字说明），每次最多 5,000 条笔记、10 MB；挖空（Cloze）笔记转为填空题。
- 学习提醒依赖浏览器推送：iOS 需先“添加到主屏幕”；提醒在设定时间后 3 小时内发送一次，服务器停机超过这个窗口当天不再补发。
- 撤销自评只在 15 分钟内、且该题之后没有新的自评时可用。
- 知识图谱最多显示最近更新的 2,000 个知识点与 3,000 道题目；题目较多时默认隐藏题目节点（可在图例中打开，下钻时始终显示）。
- 倒计时以服务器时间为准并校正设备时钟偏差；考试期间离开页面计时继续。

## 许可

本项目以 [PolyForm Noncommercial License 1.0.0](./LICENSE) 发布，中文摘要见 [LICENSE.zh-CN.md](./LICENSE.zh-CN.md)。

- 可以：个人学习、研究，在本地或自己的服务器上部署和修改。
- 未经作者书面授权不可以：任何商业用途，包括收费部署、靠它获利，以及基于本项目二次开发后商用。

需要商业授权请通过 Issues 联系作者。

