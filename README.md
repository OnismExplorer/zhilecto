<p align="center">
  <img src="public/brand/zhilecto-logo.png" alt="知拾" width="120" />
</p>

<h1 align="center">知拾 Zhilecto</h1>

<p align="center">
  <strong>拾起点滴，积累成知</strong><br />
  面向面试准备的个人题库与间隔复习应用：在电脑上整理题目和笔记，在手机上用碎片时间练习。
</p>

<p align="center">
  <a href="https://github.com/OnismExplorer/zhilecto/actions/workflows/ci.yml"><img src="https://github.com/OnismExplorer/zhilecto/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue" alt="License: PolyForm Noncommercial 1.0.0" /></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.20-339933?logo=nodedotjs&logoColor=white" alt="Node.js ≥ 22.20" />
  <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/database-SQLite%20%7C%20PostgreSQL%20%7C%20MySQL-4169E1" alt="SQLite | PostgreSQL | MySQL" />
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="docs/FEATURES.md">功能清单</a> ·
  <a href="docs/DEPLOYMENT.md">部署</a> ·
  <a href="#文档">文档</a> ·
  <a href="#许可">许可</a>
</p>

---

## 简介

知拾把刷题和知识巩固放进一个循环：**整理内容 → 尝试回答 → 查看要点 → 自评掌握程度 → 按记忆规律安排下次复习**。

- **自己部署，数据归自己**：一个 Node.js 应用加一个数据库，默认用 SQLite，零配置即可运行；没有分析或追踪 SDK。
- **为面试准备设计**：从岗位描述拆出要准备的方向，按面试日期安排冲刺，面试后把被问到的题记进题库。
- **随时随地练**：响应式网页、可安装的 PWA（支持离线练习）、每日提醒，以及微信小程序。
- **AI 可选**：配置模型后可以拆题、出相似题、分析错因、模拟面试追问；不配置也能完整使用。

## 功能亮点

| | |
| --- | --- |
| **题库与题型** | 单选、多选、判断、填空、排序、代码输出、问答、系统设计、编程九种题型，Markdown 与代码高亮；专题可嵌套，标签可着色；每次修改都保留历史版本 |
| **科学复习** | 固定间隔或 FSRS-4.5 记忆模型，可用自己的复习记录校准参数；错题本、知识卡片、3 分钟速览 |
| **练习与考试** | 按计划复习或自由组卷；客观题即时判分并自动记录掌握程度；限时考试、答题卡、逐题解析与复盘 |
| **编程题** | 带补全的编辑器，任意语言；未配置判题服务时 JS / TS / Python 在浏览器中判题，也可接入自带的 Docker 判题服务或 Judge0；输出差异逐行标出 |
| **面试准备** | 学习计划、岗位描述拆解、面试冲刺、模拟面试（录音与 AI 追问）、面试复盘 |
| **一起学** | 学习小组（一起连续天数、每周合作目标、拍一拍）、每周挑战（先和以往的自己比）、共享与官方题库、学习周报分享卡片 |
| **随处可用** | PWA 离线练习、浏览器推送提醒、系统分享菜单「随手收题」、微信小程序、浅色 / 深色主题 |
| **数据进出** | 导入 CSV、Excel、Anki 牌组与 Markdown / ZIP；含附件的完整备份与合并恢复；数据库级定时备份 |
| **多人与管理** | 邮箱、GitHub 登录，两步验证；后台角色与权限、邀请注册、公告、操作日志与错误日志 |

每个模块的完整说明见 **[功能清单](docs/FEATURES.md)**。

## 快速开始

### 用 Docker 试用

```bash
git clone https://github.com/OnismExplorer/zhilecto.git
cd zhilecto
docker build -t zhilecto .
docker run -d --name zhilecto -p 3000:3000 \
  -v zhilecto-data:/app/data \
  -e DATABASE_DRIVER=sqlite -e SQLITE_PATH=/app/data/zhilecto.db \
  -e DATABASE_MIGRATE_ON_START=1 -e COOKIE_SECURE=false \
  zhilecto

# 创建第一个账号
docker exec zhilecto node --import tsx scripts/user.ts create --email you@example.com --password '至少8位密码'
```

打开 http://localhost:3000 登录。`COOKIE_SECURE=false` 只用于本机的 HTTP 访问；部署到服务器时请放在 HTTPS 反向代理后面，并去掉这一项。

### 从源码运行

需要 Node.js ≥ 22.20。

```bash
git clone https://github.com/OnismExplorer/zhilecto.git
cd zhilecto
cp .env.example .env.local      # 默认使用 SQLite，无需其他配置
npm ci
npm run db:migrate
npm run db:seed                 # 可选：演示账号 demo@zhilecto.app / zhilecto-demo
npm run dev                     # http://localhost:3000
```

改用 PostgreSQL 或 MySQL、运行测试，以及脚本说明见 **[开发指南](docs/DEVELOPMENT.md)**。

## 部署

| 规模 | 推荐 |
| --- | --- |
| 个人 / 小团队 | SQLite，单个应用进程，数据文件放在持久化磁盘上 |
| 多人 / 多实例 | PostgreSQL ≥ 15（自建、Supabase、Neon、RDS 等），启用行级安全 |
| 微信云托管 | MySQL 5.7 / 8.0，用仓库里的 `Dockerfile` 构建 |

环境变量、反向代理、健康检查、备份与恢复见 **[部署与运维](docs/DEPLOYMENT.md)**。

## 技术栈

- **Next.js 16**（App Router、Server Actions）、**React 19**、**TypeScript**、**Tailwind CSS 4**
- **SQLite**（Node.js 内置 `node:sqlite`）/ **PostgreSQL** / **MySQL**，自研的小型 SQL 模板层把同一套查询编译到三种方言
- **Zod** 前后端共享校验；Markdown 经过净化后渲染
- **Vitest**（单元测试，以及在 PostgreSQL 和 SQLite 上各跑一遍的集成测试）、**Playwright**（端到端测试）

数据隔离与安全设计见 [开发指南 → 安全模型](docs/DEVELOPMENT.md#安全模型)。

## 文档

| 文档 | 内容 |
| --- | --- |
| [功能清单](docs/FEATURES.md) | 全部功能、导入格式与已知限制 |
| [开发指南](docs/DEVELOPMENT.md) | 本地开发、数据源、脚本与测试、安全模型、目录结构 |
| [部署与运维](docs/DEPLOYMENT.md) | 部署方式、环境变量、备份与恢复 |
| [AI 模型与部署模式](docs/AI-MODEL-SETTINGS.md) | 配置 AI 模型、共享模型审批、私人部署与公用系统 |
| [编程题](docs/CODING-QUESTIONS.md) | 编程题的编辑、测试用例与判分 |
| [判题服务](docs/JUDGE.md) · [Judge0 本地部署](docs/JUDGE0-LOCAL.md) | 远程与本地判题服务的部署 |
| [AI 编程评测](docs/AI-CODING-SETUP.md) | AI 编程评测队列的配置 |
| [Markdown 导入](docs/MARKDOWN-IMPORT.md) | 批量导入 Markdown 笔记 |
| [微信小程序](docs/MINIPROGRAM.md) | 小程序的开发与上线 |
| [产品目标](GOAL.md) · [验收记录](docs/VERIFICATION.md) · [可靠性](docs/RELIABILITY.md) · [体验走查](docs/UX-REVIEW.md) | 设计基线与测试记录 |

## 参与贡献

欢迎提交 Issue 和 Pull Request。开始之前请先阅读 [贡献指南](CONTRIBUTING.md)。发现安全问题请按 [安全策略](SECURITY.md) 私下报告，不要公开提 Issue。

## 许可

本项目以 [PolyForm Noncommercial License 1.0.0](./LICENSE) 发布，中文摘要见 [LICENSE.zh-CN.md](./LICENSE.zh-CN.md)。

- 可以：个人学习、研究，在本地或自己的服务器上部署和修改。
- 未经作者书面授权不可以：任何商业用途，包括收费部署、靠它获利，以及基于本项目二次开发后商用。

需要商业授权请通过 Issues 联系作者。
