# AI 模型与部署模式

「管理 → AI 助手」提供模型配置和申请管理；「设置」也有入口。

- 管理员：在后台（`/admin`）的「部署与注册」切换私人部署 / 公用系统，在「AI 模型」配置和停用系统共享模型、批准、拒绝或撤销使用申请（审批结果会通知申请人）；也可以在「AI 助手 → 模型设置」（`/manage/ai/models`）配置自己的个人模型。
- 普通用户：在「AI 助手 → 模型设置」配置个人模型、申请使用共享模型。「AI 助手」页本身只放拆题、分类、追问等工具和待确认草稿。
- 普通用户：配置自己的模型后直接使用；共享模型须填写用途并通过审批。个人模型和共享模型可以切换，个人密钥不向其他账号开放。
- 两种部署模式下，共享模型都需要审批。私人部署不开放任何注册（登录页不显示注册入口，`/register` 显示「暂不开放注册」）；公用系统的登录页显示「注册」，任何人都可以用邮箱和密码注册（同一来源地址每 10 分钟最多 5 次），GitHub 注册继续遵循 `GITHUB_SIGNUP` 和 `GITHUB_ALLOWED_LOGINS`。注册得到的都是普通账号。已有账号登录、绑定 GitHub 和账号间的数据隔离不受影响。
- 拆题、分类、追问、回答评分和 AI 编程评测使用当前账号选用的模型。后台编程评测每次生成前重新检查权限，模型发生变化时需重新提交，避免一次评测混用模型。

## 部署与管理员

先运行 `npm run db:migrate`。升级时最早创建的未停用账号成为初始管理员；空库通过 `npm run user -- create ...` 创建的首个管理员由部署者控制。后续创建账号默认普通用户，可指定 `--role admin`。

PostgreSQL 部署的 Web 服务及编程评测 worker 均需设置服务器专用的 `DATABASE_ADMIN_URL`，用于受授权检查保护的配置表访问；业务数据仍走普通应用角色及原有行级隔离。

```powershell
npm run user -- list
npm run user -- set-role --email owner@example.com --role admin
npm run user -- set-role --email member@example.com --role user
```

不能通过此命令移除最后一个管理员。系统默认私人部署，在网页切换模式后立即生效。

## 模型服务与密钥

网页可选择以下接口协议，个人模型和管理员共享模型均支持：

| 接口协议 | 默认 API 基础地址 | 说明 |
| --- | --- | --- |
| Anthropic Messages | `https://api.anthropic.com` | 使用 Messages API 与 `x-api-key`，兼容常见 Anthropic 网关 |
| OpenAI Chat Completions | `https://api.openai.com/v1` | 使用 Bearer 密钥、`max_completion_tokens` 和 JSON mode |
| OpenAI 兼容接口 | `https://api.openai.com/v1` | Chat Completions 格式，使用兼容服务常见的 `max_tokens`；填写厂商 API 基础地址 |
| OpenAI Responses | `https://api.openai.com/v1` | 使用 Responses API、`max_output_tokens` 和 JSON mode |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | 使用原生 `generateContent`、`x-goog-api-key` 和 JSON 输出 |

服务地址留空使用表中默认值；自定义地址填写 **API 基础路径**，包含厂商要求的 `/v1`、`/compatible-mode/v1` 或 `/v1beta` 等版本路径，不要填写完整的 `/chat/completions` 等操作地址。模型名称填写该服务实际支持的模型 ID。OpenAI 兼容接口适用于提供这一协议的第三方服务，并不表示支持所有厂商的专用 API。

输出按所选协议发送并解析，再在本地执行 JSON 和 Zod 校验。拒答、输出截断和服务故障分别处理，不自动更换模型、协议或发起付费重试。OpenAI 和 Responses 请求明确关闭存储。编程评测同时绑定接口协议和返回模型版本，协议发生变化或返回模型版本不一致时需重新提交；Gemini 等服务也应使用可对应实际返回版本的模型 ID。

协议说明依据 [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)、[OpenAI JSON 输出](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses) 和 [Gemini generateContent](https://ai.google.dev/api/generate-content) 官方文档。当前是文本 / JSON 任务接入，不包含图像、语音、工具调用、厂商 OAuth 或云平台专有鉴权。

个人网关地址需部署者加入 `AI_ALLOWED_BASE_URLS`（逗号分隔，完整基础地址精确匹配，忽略末尾斜杠）。上表中的官方地址默认开放。管理员可配置内网或自托管网关，普通用户不能任意让服务器请求内网地址。更换协议或地址必须重新输入密钥，避免把旧密钥发送给另一服务；接口不跟随重定向。

密钥以 AES-256-GCM 加密入库，不回显、不进入用户备份或客户端页面。`AI_CONFIG_SECRET` 可指定稳定的加密密钥材料。未设置时自动生成本机密钥文件，默认位于 SQLite 文件同目录，其他情况位于 `data/ai-config.key`；可用 `AI_CONFIG_KEY_DIR` 指定目录。

同一把密钥也用来加密账号的两步验证密钥。**备份和迁移数据库时须同时保存密钥材料；多实例部署和独立 worker 必须共用 `AI_CONFIG_SECRET` 或同一个密钥目录。** 更换或丢失加密密钥后须重新填写已保存的模型密钥。

环境变量 `AI_PROVIDER` 可选 `anthropic`（默认）、`openai`、`openai-compatible`、`openai-responses`、`gemini` 或 `off`。`AI_API_KEY`、`AI_MODEL`、`AI_BASE_URL` 作为共享模型的后备配置保留，同样受审批控制；也可按协议分别使用 `ANTHROPIC_API_KEY`、`OPENAI_API_KEY` 或 `GEMINI_API_KEY`。非 Anthropic 协议需明确设置 `AI_MODEL`。网页保存的共享配置优先；停用共享配置不会退回环境变量。新编程评测通过网页选择模型，原 `AI_CODING_MODEL` 等不再覆盖网页选择。

## 用量与限额

「后台 → AI 模型 → 用量与限额」（`ai.manage` 权限）按天、功能、模型、用户统计近 7 / 30 / 90 天的调用次数、token 和失败数。每次调用在发出前先记一行（失败和中途放弃的也算），完成后补上模型、token 与结果；不记录任何内容，明细保留半年。

「近半年每日用量」是一张按天的热力图，可在调用次数与 token 之间切换，悬停或点按看当天的数字，也能展开成表格；日期按管理员的时区计算。每个用户在「管理 → AI 助手」能看到只含自己调用的同样一张图（共享模型和自己的密钥都算）。

- **每人每小时**：默认 30 次，个人模型和共享模型都算。
- **共享模型每人每天**：默认不限；打开后按 24 小时计算，只限制共享模型，用自己密钥的不受影响。
- **单独限额**：在用量页的用户行或用户详情页，为某个用户单独设置，优先于全站限额。

修改限额会记入操作日志，下一次调用起生效。用户在「AI 助手」页能看到自己已用的次数。
