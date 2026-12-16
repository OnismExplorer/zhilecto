# 贡献指南

感谢你愿意改进知拾。下面是提交 Issue 和 Pull Request 前需要知道的事。

## 提 Issue

- **报告问题**：写清楚复现步骤、期望结果和实际结果，附上浏览器、操作系统和数据源（SQLite / PostgreSQL / MySQL）。如果页面显示了「错误编号」，请一并附上。
- **功能建议**：先说明想解决的问题和使用场景，再说想要的做法。
- **安全问题**：请不要公开提 Issue，按 [安全策略](SECURITY.md) 私下报告。

## 提 Pull Request

1. 较大的改动请先开 Issue 讨论，避免方向不一致白费功夫。
2. 按 [开发指南](docs/DEVELOPMENT.md) 在本地跑起来。
3. 提交前在本地通过以下检查：

   ```bash
   npm run lint
   npm run typecheck
   npm test
   npm run test:integration    # 需要本机 PostgreSQL，见开发指南
   ```

   涉及页面交互的改动，请补充或更新 `tests/e2e/` 中的端到端测试。CI 会在每个 PR 上运行全部检查。
4. 数据库结构的改动需要为 `db/migrations/` 下的三种数据源各写一个迁移，并保持数据隔离（PostgreSQL 的行级安全、SQLite 与 MySQL 的写保护触发器）。
5. 提交信息使用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/) 格式，例如 `fix(practice): keep the timer running after a reload`。
6. 一个 PR 只做一件事，并在描述里写清楚改了什么、为什么改、怎么验证的。

## 代码约定

- 界面文字使用简体中文，语气平实；代码、注释和提交信息使用英文。
- 这个项目使用的 Next.js 版本有不少不兼容的改动，写 Next.js 相关代码前请先读 `node_modules/next/dist/docs/` 中对应的说明。
- 每个 Server Action 和 Route Handler 都要重新校验会话和权限，不信任请求中传来的用户 ID。

## 许可

本项目以 [PolyForm Noncommercial License 1.0.0](LICENSE) 发布。提交贡献即表示：

- 你有权提交这些内容；
- 你的贡献以本项目的许可发布；
- 你同意作者在向他人提供商业授权时一并使用、修改和再许可你的贡献。
