# 开发指南

在本机从源码运行、测试和参与开发。部署到服务器见 [部署与运维](DEPLOYMENT.md)，环境变量的完整说明也在那里。

## 1. 依赖

- Node.js ≥ 22.20.0（运行时与 Node 类型声明按 22.x 对齐；本轮在 22.20.0 验证，早期记录使用 24.22）
- 使用 PostgreSQL 时：PostgreSQL ≥ 15（开发验证使用 16.15）

## 2. 选择数据源

```bash
cp .env.example .env.local
```

**SQLite（默认，零配置）**：`.env.local` 中 `DATABASE_DRIVER=sqlite`，数据保存在 `SQLITE_PATH`（默认 `./data/zhilecto.db`）。

**PostgreSQL**：以超级用户执行一次 `sudo -u postgres psql -f db/bootstrap-local.sql`（创建两个角色和 dev / test / e2e 三个库），然后在 `.env.local` 中设置 `DATABASE_DRIVER=postgres`、`DATABASE_URL`、`DATABASE_ADMIN_URL`（示例已写在 `.env.example` 中）。

## 3. 安装、迁移与启动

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
| `npm run judge:start` | 启动独立编程判题黑盒（需 `.env.judge.local`、私有测试用例目录与 Judge0 执行器，见 [指南](JUDGE.md)） |
| `npm run judge:build` / `judge:local` / `judge:test` | 准备本地工具链镜像 / 启动独立本地判题服务 / 真实 Docker 验证；远程故障时可自动回退，无需公网 |
| `npm run ai-coding:worker` | AI 编程评测后台队列；编程题详情页支持提示词 / 源码两种提交与双指标报告，见 [配置指南](AI-CODING-SETUP.md) |

首次运行端到端测试前安装浏览器：`npx playwright install chromium`（跨浏览器另加 `firefox webkit`）。

Windows 的 SQLite 端到端入口同样使用 `npm run test:e2e:sqlite`，可附加 `-- --project desktop` 等参数。如果已安装完整 Chromium、尚未安装 headless shell，可设置 `E2E_CHROMIUM_CHANNEL=chromium`。使用隔离容器时，可用 `TEST_DATABASE_PORT` 指定本机测试 PostgreSQL 的端口，不必修改已提交的测试配置；仅允许回环地址。

## 技术栈

- **Next.js 16**（App Router、Server Actions、Turbopack）+ **React 19** + **TypeScript**；**Tailwind CSS 4**
- **数据源可选**：**PostgreSQL ≥ 15**、**MySQL 5.7 / 8.0** 或 **SQLite**（Node.js 内置 `node:sqlite`，零配置）
- 自研的小型 SQL 模板层（`src/lib/db/sql.ts`）：同一套查询编译到两种方言
- **Zod 4** 前后端共享校验；**react-markdown + remark-gfm + rehype-sanitize** 安全渲染
- **@anthropic-ai/sdk**（AI 助手，可选）；**fflate**（ZIP）；Excel 读写为无依赖实现
- **Vitest**（单元 / 两种数据库的集成与性能测试）+ **Playwright**（端到端）

## 安全模型

- **每条用户数据查询都显式按 `owner_id` 过滤。** 在 PostgreSQL 上另有第二层：应用角色 `zhilecto_app` 没有 `BYPASSRLS`，每个事务设置 `app.user_id`，所有业务表启用行级安全，跨用户关联由含 `owner_id` 的复合外键阻止。共享题库的跨用户访问由专门的 RLS 策略控制。
- 在 SQLite 上（没有 RLS）：写保护触发器拒绝写入不属于当前事务用户的行；同属关系由触发器校验。
- 每个 Server Action / Route Handler 都重新校验会话，不信任页面状态或请求体里的用户 ID。
- Markdown 不渲染原始 HTML；链接只允许 http(s) / mailto，图片只允许 https 或自己的附件。上传文件按内容识别类型，不接受 SVG。
- GitHub 登录使用 state + PKCE；不会按邮箱自动合并账号（避免抢占），已有账号请在设置中绑定。
- 两步验证密钥加密存储（AES-256-GCM，密钥同 `AI_CONFIG_SECRET`），恢复码只存哈希；每个验证码只能用一次，输错计入登录限流。
- 后台按权限控制：页面、操作和服务三层分别校验，服务在执行改动的同一事务里重新确认权限，角色收回后立即生效。
- 服务器代为下载外链图片时只连接公网地址（连接时校验 DNS 结果，重定向同样校验），并限制大小与时间。
- CSV 导出对 `= + - @` 开头的单元格做公式注入转义；私有页面不进入共享缓存。

## 目录结构

```text
db/migrations/{postgres,sqlite,mysql}/  # 三种数据源的 SQL 迁移
docs/                             # 功能清单、部署、判题、验收记录等文档
fixtures/                         # 无私人信息的导入示例
public/sw.js                      # Service Worker（离线壳与静态资源，不缓存私有数据）
miniprogram/                      # 微信小程序
scripts/                          # migrate / user / seed-demo / db-backup / build-templates
src/app/                          # 路由：(app) 带主导航；(focus) 专注模式（卡片、速览、面试）；practice；offline；s/[token] 公开分享
src/features/                     # 按功能划分：questions / knowledge / practice / exams / wrongbook / review / plans /
                                  # interview / banks / groups / challenges / solutions / engagement / points / ai …
src/lib/                          # db（驱动与 SQL 层）、auth（会话、GitHub）、review（固定间隔 / FSRS / 校准）、
                                  # search、realtime、safe-fetch、offline（IndexedDB）、validation、time、reading、
                                  # question-types（题型校验与判分）、metrics（正确率与鼓励语）、judge（判题接口）
tests/unit|integration|e2e|perf
```
