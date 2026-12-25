# 编程题判题黑盒

实现标准输入 / 标准输出判题。浏览器提交作答，服务器校验题目归属后加载用例和限制；不接受作答者为本次执行指定测试用例、执行命令、语言 ID 或网络权限。练习与考试通过 `src/lib/judge/index.ts` 接入，支持 ACM 全部通过得分与 OI 按用例比例得分。

更新：网站题目编辑支持用例、限制与 ACM / OI 判分，需应用新增数据库迁移，见 [编程题编辑与升级](CODING-QUESTIONS.md)。开启 `JUDGE_ALLOW_INLINE_TASKS=true` 后，受认证的网站服务器可发送从所属账号数据库读取的 `task`；浏览器不能直接指定本次判题用例或运行参数。该模式下请求体上限为 1 MB，未开启时维持原有私有目录协议和 450,000 字节限制。

**本地故障回退已实现**：远程请求超时、连接失败、响应损坏、HTTP 429 / 5xx 时，网站自动调用同机的本地 Docker 判题服务。它直接使用本机镜像中的 Java / C++ 等工具链，完全不调用 Judge0，也不需要公网。见下方「本地服务与自动回退」。

## 架构与取舍

```text
已登录用户 → Next.js Server Action（校验题目归属）
           → HTTP 判题适配器 → 远程 judge 服务 → Judge0 / Isolate
                   │ 超时、断连、故障
                   └→ 本机 127.0.0.1:4011 → 独立 Docker 容器编译 / 执行
```

采用成熟执行器，自己实现小而清晰的判题协议。参考 [Judge0 CE API](https://ce.judge0.com/) 的异步批量提交、token 轮询、资源限制与状态定义，以及 [Isolate](https://github.com/ioi/isolate) 的执行隔离。Judge0 承担编译与执行；本服务拥有标准答案、输出比对规则和业务判分。网站服务器进程从不执行用户代码。未配置判题服务时，练习中的 JavaScript / TypeScript / Python 答案在作答者自己浏览器的 Web Worker 中运行（见 [编程题说明](CODING-QUESTIONS.md#练习中作答与判题)），结果只影响作答者本人的复习记录。

私有用例按题目 UUID 索引，保存在 judge 主机的 JSON 文件中。标准答案不发送给 Judge0，只把当前用例输入送入沙箱；响应不返回输入、标准答案、stdout、stderr、编译器原始日志或后端地址。每个用例单独运行，通过数 / 总数形成分数；一个用例出错不会阻止其他用例计分。Judge0 返回内部错误、token 缺失、响应损坏、连接失败等情况时，整个任务失败，不伪造零分。

## 接口

`POST /run`，`Content-Type: application/json`，`Authorization: Bearer <JUDGE_SERVICE_TOKEN>`：

```json
{ "questionId": "题目UUID", "language": "python", "code": "print(sum(map(int, input().split())))" }
```

正常判题响应（兼容网站原有的 `passed/total` 协议）：

```json
{ "passed": 4, "total": 4, "verdict": "AC", "message": "AC · 通过 4/4" }
```

| verdict | 含义 |
| --- | --- |
| AC | 所有用例通过 |
| WA | 输出与答案不符（含非 UTF-8 输出） |
| TLE | 执行超时 |
| CE | 编译错误 |
| RE | 运行错误 / 信号终止 |
| OLE | 返回输出超过 64 KiB |

混合结果的 verdict 取用例顺序中第一个失败，`passed/total` 始终涵盖全部用例。执行器因文件大小限制直接终止程序时，Judge0 可能报告信号型 RE，而不是 OLE；本地 Docker 执行器按程序的内存峰值和终止信号区分「超出内存限制」（verdict 仍为 RE）与段错误等；Judge0 只转述它给出的信息。

| HTTP | 含义 |
| --- | --- |
| 400 / 413 / 415 | 请求格式无效 / 请求过大 / 非 JSON |
| 401 | 服务令牌无效 |
| 404 | 路由不存在或题目未配置 |
| 422 | 此题未允许该语言 |
| 429 | 并发容量已满，可稍后重试 |
| 502 / 504 | 执行服务故障 / 总等待时间超时 |

### 运行参考解答：`POST /execute`

出题时用参考解答生成期望输出。请求与 `/run` 相同，但必须带网站题目 `task`（期望输出留空），因此只在 `JUDGE_ALLOW_INLINE_TASKS=true` 时可用，否则返回 403。服务按 `task` 的语言、时间和内存限制逐个运行输入，不做比较，返回每个输入实际打印的内容：

```json
{ "results": [{ "verdict": "OK", "stdout": "3\n" }, { "verdict": "TLE" }] }
```

`verdict` 为 OK / CE / RE / TLE / OLE / NOT_UTF8（输出不是 UTF-8 文本），只有 OK 带 `stdout`。每个结果还可以带 `message`（编译器或程序的错误输出、终止原因，最多约 4000 字符）和 `timeMs`（CPU 时间）；网站据此告诉作答者错在哪里。编译失败，或前 3 个输入都超时后，其余输入不再运行。

请求可以带 `budgetMs`（100–60000）：服务在这段时间内尽量多地运行输入，然后返回**前若干个**的结果（至少 1 个），调用方再为其余输入发下一次请求。网站用它分段判题（第一段 4 秒，之后每段 10 秒），所以能显示进度、随时停止，一份很慢的提交也不会一直占住并发名额。不带 `budgetMs` 时每个输入都有结果。服务返回 429 时，网站排队重试，最多 90 秒。

旧版服务不返回 `message` / `timeMs` 时，网站只显示结果类型。使用**自定义判题程序**的题目也通过这个接口判题：网站先运行作答代码，再把每个正常结束的输出连同输入、参考输出交给判题程序运行（每次 5 秒、256 MiB），按判题程序第一行是否为 `AC` 计分，`/run` 不参与（见 [编程题说明](CODING-QUESTIONS.md#自定义判题程序special-judge)）。网站每次最多发送 200 个输入（约 600 KB），失败时的回退规则与判题相同。不认识 `budgetMs` 的旧版服务返回 400，网站随后改为每次 10 个输入、不带 `budgetMs`，仍能判题，只是慢得多，请尽快升级。更早的判题服务没有这个接口（404）时，网站提示升级并开启 `JUDGE_ALLOW_INLINE_TASKS`。

`GET /healthz` 只返回服务存活状态，不代表 Judge0 worker 可用。没有公开的用例读取接口。网站沿用原有容错约定：未启用判题、代码为空、未配置用例或服务故障时结果为 `null`，保留自评；真实判题得到 CE / RE / TLE 时则按通过数计分。练习界面展示每次提交的 verdict 与通过数（运行样例时逐个样例展示）；考试只使用正确性与分数。

## 本地配置

### 监听端口

| 服务 | env 文件 | 端口变量 | 未配置时默认值 |
| --- | --- | --- | --- |
| 网站（开发 / 生产） | `.env.local`（也支持 Next.js 标准环境文件） | `PORT` | `3000` |
| Judge0 判题网关 | `.env.judge.local` | `JUDGE_PORT` | `4010` |
| 本地 Docker 判题服务 | `.env.judge-local.local` | `JUDGE_PORT` | `4011` |

判题服务默认仅监听 `127.0.0.1`，监听地址可通过各自文件中的 `JUDGE_HOST` 配置。修改判题端口后，同步更新网站 `.env.local` 中的 `JUDGE_URL` / `JUDGE_LOCAL_URL`，并重启对应服务。两个判题进程分别加载各自的 env 文件，因此可使用同名端口变量。数据库和上游 Judge0 的端口分别在 `DATABASE_URL` / `DATABASE_ADMIN_URL` 和 `JUDGE0_URL` 中配置，它们是连接地址，不是网站监听端口。

自部署 Judge0 的完整步骤见 [Judge0 CE 本地部署与接入](JUDGE0-LOCAL.md)，包含 Linux / cgroups 要求、官方特权容器边界、凭据、端口限制、真实执行检查和网站配置。仅使用项目自带 Docker 执行器时，直接阅读下方「本地服务与自动回退」，无需安装 Judge0。

1. 在独立 Linux 主机上准备自己的 Judge0 CE API 与 worker。按 [上游文档](https://github.com/judge0/judge0) 部署维护中的版本、应用安全修复；确认该主机的内核、cgroups 和 Isolate 支持。不要把公开演示服务作为生产执行器，不要在网站主机上运行有权限的判题 worker。
2. 确认 Judge0 的 `/languages`，把实际语言 ID 写入目录。示例 ID 对应 CE 常见版本，不能保证适用于所有实例。目录的 `languages` 也是每道题的语言白名单。
3. 在项目根目录创建 `data/judge/`，复制 `services/judge/catalog.example.json` 为 `data/judge/catalog.json`。在网站创建编程题，把键 `replace-with-your-question-uuid` 换成该题 URL 中的 UUID。题面注明「读取两个整数，输出它们的和」，选择对应语言。
4. 复制 `services/judge/.env.example` 为根目录 `.env.judge.local`，填写私有 Judge0 地址、可选 API token、目录路径与随机服务令牌（至少 32 字符；可用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 生成）。
5. `npm ci` 后运行 `npm run judge:start`。目录在启动时校验并读入；修改后重启服务，已有运行中的任务继续使用旧快照。多实例需同步相同目录。
6. 网站的 `.env.local` 增加以下配置并重启网站：

```dotenv
JUDGE_PROVIDER=http
JUDGE_URL=http://127.0.0.1:4010/run
JUDGE_TOKEN=与JUDGE_SERVICE_TOKEN一致的令牌
```

Python 示例答案：

```python
import sys
a, b = map(int, sys.stdin.read().split())
print(a + b)
```

Java 使用 `public class Main`；目录里的题目提交完整程序。网站自己的题目走 `/execute`：函数题由网站把作答代码包装成完整程序后发送，自定义判题程序和返回值比较也在网站这一侧完成，判题服务只负责运行。不支持交互题和多文件提交。

SQL 题中，SQLite 和 PostgreSQL 在作答者的浏览器里运行，不经过判题服务；MySQL 题由本地 Docker 判题服务运行，语言名是 `mysql`。Judge0 没有 MySQL，会返回 422：同时配置了远程 Judge0 和本地服务时，MySQL 题自动交给本地服务，其他语言仍按原来的顺序。

## 目录约束与输出比较

- 每题 1–1000 个用例，每个输入 / 期望输出最多 65,536 字符，目录文件最多 10 MB。目录校验失败时拒绝启动。
- `exact`：仅统一 CRLF / LF 后精确比较。
- `trim-end`（默认）：统一换行后忽略整个输出末尾空白，保留行内空白与前导空白。
- `tokens`：按空白切分逐 token 比较，`3.0` 与 `3` 不相等。
- 默认每例运行时 CPU 2 秒、墙钟 5 秒、内存 256,000 KB。允许的上限分别为 10 秒、20 秒、512,000 KB；以 Judge0 实例实际允许的限制为准。编译阶段配额由 Judge0 自身配置控制，不能将这些运行时设置视为编译阶段的配额。

## 部署边界

judge 默认仅监听 `127.0.0.1:4010`，每进程并发 2 个请求，满额立即 429，不维护内存等待队列；每个请求最多 1000 个用例，按每批 20 个（Judge0 默认的 `MAX_SUBMISSION_BATCH_SIZE`）、每轮最多 60 个分批投递和查询；带 `budgetMs` 时先投递 10 个，再按测得的速度决定后面每轮的数量。多实例的总并发是实例数乘以此设置，应同时配置 Judge0 的队列上限与 worker 数量。没有自动重试 POST，避免连接中断后重复执行。

请求体按实际流量限 2,000,000 字节，代码限 100,000 字符；请求头 / 上传超时 10 秒。执行器请求共享 60 秒总预算，轮询间隔 250 ms；网站适配器等待 70 秒。反向代理的响应超时应大于 70 秒。超出等待预算或客户端断开会停止本服务的等待，但**已经投递的 Judge0 任务不会被撤销**，仍由执行器的用例资源限制与队列管理收尾。服务重启时同样不会恢复等待中的 HTTP 请求；客户端可稍后重试。

Judge0 API 和黑盒接口均只开放给受信任服务；跨主机使用私网与 TLS。分别设置 Judge0 的 `enable_network=false`、`allow_enable_network=false`（按实例 API 行为验证），禁止外部用户绕过黑盒直接提交。Judge0 的 sandbox worker 应使用独立主机 / 虚拟机，无网站数据库凭据或宿主目录挂载，及时跟进 [上游安全公告](https://github.com/judge0/judge0/security/advisories)。黑盒始终显式提交 `enable_network=false`、固定进程 / 文件限制，拒绝调用方额外参数、拒绝 HTTP 重定向。

Judge0 CE 1.13.1 官方 Compose 中的 server / workers 使用特权模式，应部署在独立、无业务凭据的虚拟机中，并跟进安全修复；不能将它描述成无特权方案。项目自带的本地 Docker 执行器不使用特权模式。沙箱主机的内核与隔离部署需要运维验证，普通 Node.js 进程本身不是不可信代码的安全边界。`data/` 和 `.env*.local` 已由 `.gitignore` 排除，真实用例不要提交到公开仓库。此版是个人 / 小规模同步判题入口；公开竞赛所需的持久化任务队列、按用户配额、提交历史、考试答案版本绑定和到时后台判题不在此服务内，服务端到时自动交卷继续沿用项目现有逻辑。

## 本地服务与自动回退

### 安装（联网时一次性准备）

要求 Node.js ≥ 22.20、Docker Engine 的 Linux 容器模式；Windows 使用 Docker Desktop / WSL2。镜像包含 Java 17、C++17、C17、Python 3、JavaScript、TypeScript、Go、Rust 和 Shell 工具链。只使用标准库，不在判题时安装 Maven / npm / pip / Go 模块依赖；`other` 不支持。镜像还带有 MySQL 8.4，用来判 MySQL 题：每个容器启动自己的数据库（约 1 秒），每个用例使用全新的数据库，作答的账号只能访问这个数据库；没有网络，不能读写文件，容器结束后全部丢弃。

升级到支持 MySQL 的版本后需要重新运行 `npm run judge:build`。如果设置过 `JUDGE_LANGUAGE_IDS`，在其中加上 `"mysql":1` 才会启用。MySQL 取自官方镜像 `mysql:8.4`，可以用构建参数 `MYSQL_IMAGE` 换成镜像站的地址。

```sh
npm ci
npm run judge:build
```

构建可能下载较大的工具链镜像，仅首次准备 / 更新需要联网。离线电脑可以在相同 CPU 架构的联网电脑构建后迁移：

```sh
docker save -o zhilecto-judge-local.tar zhilecto-judge-local:1
# 将 tar 文件复制到离线电脑后：
docker load -i zhilecto-judge-local.tar
```

复制 `services/judge/local.env.example` 为项目根目录 `.env.judge-local.local`。生成至少 32 字符的随机令牌，填写 `JUDGE_SERVICE_TOKEN`，设置 `JUDGE_CATALOG_PATH`。本地与远程服务使用相同题目 UUID 和用例版本；可以直接共用前文的目录格式，`languages` 的键作为本地语言白名单，其数字 ID 只供远程 Judge0 使用，本地忽略数值。

升级网站后请重新执行 `npm run judge:build` 并重启判题服务：编译参数、内存统计和错误信息都在镜像里的 `worker.py` 中，旧镜像不会自动更新。

```sh
npm run judge:local
```

启动会检查 Linux Docker 引擎、内存 / PID / CPU 配额支持和本机镜像是否存在。缺少引擎 / 镜像时拒绝启动，不会偷偷改用宿主机 `javac` / `g++`，也不会在运行时拉取镜像。服务固定只允许监听回环地址，默认 `127.0.0.1:4011`。

### 网站配置

在网站 `.env.local` 中添加并重启 Next.js：

```dotenv
# 正常情况先走远程
JUDGE_PROVIDER=http
JUDGE_URL=https://your-private-remote-judge/run
JUDGE_TOKEN=远程服务令牌

# 远程无响应时，使用完全独立的本地执行器
JUDGE_LOCAL_URL=http://127.0.0.1:4011/run
JUDGE_LOCAL_TOKEN=与本地JUDGE_SERVICE_TOKEN相同的随机令牌
JUDGE_REMOTE_TIMEOUT_MS=8000
JUDGE_LOCAL_TIMEOUT_MS=180000
```

只用本地、不配置远程时设置 `JUDGE_PROVIDER=none`，保留 `JUDGE_LOCAL_URL` 与令牌即可。远程服务是否可用不影响本地服务启动。

**这里的本机是运行 Next.js 服务的电脑。** 网站和本地服务一起装在电脑上时，断开公网仍可判题。若网站部署在云端，云端的 `127.0.0.1` 指向云主机，不能通过此配置调用访问者笔记本上的服务。此版本不提供浏览器跨源调用本地守护进程的功能，也不把令牌传给浏览器。用户设备完全离开网站服务器时，PWA 离线页面仍是原有的自评模式。

### 触发规则

| 远程结果 | 行为 |
| --- | --- |
| 网络错误、超时、格式损坏、429、5xx | 调用本地，保留相同代码、语言和题目 ID |
| 有效通过数（包括 0 分、WA / CE / RE / TLE） | 直接采用远程结果，不因答错回退 |
| 400 / 401 / 403 / 404 / 422 等其他 HTTP 错误 | 不掩盖参数、鉴权或题目目录错误 |
| 未配置远程，已配置本地 | 直接本地判题 |
| 本地也不可用或此题未在本地配置 | 返回无法自动评分，沿用原有自评；不伪造零分 |

一次远程故障后开启 30 秒断路保护，其间直接走本地；之后下一次提交探测远程，成功后恢复远程优先。断路状态按网站进程保存，重启后重新探测。启用回退时反向代理应允许至少 200 秒的响应等待时间，覆盖远程与本地的先后等待。远程超时并不能撤销已经投递的任务，它可能稍后执行完成；网站只采用当前请求实际返回的单个结果，不接收迟到回写。`getJudge().run()` 的成功结果带 `source: remote/local`，`judgeCode()` 继续返回现有的正确性与分数，练习 / 考试无需信任客户端分数。

### 本地隔离与限额

固定 Docker 命令通过 `spawn` 的参数数组执行，没有宿主机 shell 拼接。用例很多的请求（超过 15 个）由几个容器同时运行，每个容器 1 个处理器；全部请求合计最多 `JUDGE_LOCAL_CONTAINERS` 个（默认是处理器数减 1，最多 8；每个请求至少有 1 个），其余请求用剩下的名额。结果仍按用例顺序返回。每个容器都是新的：编译一次，然后每个用例启动一个新进程。两个用例之间会结束上一个用例留下的全部进程，清除它在 `/work` 和 `/tmp` 写的文件；编译产物被改动时重新编译，清理不掉时换一个新容器继续。程序超出内存（容器被终止）时，这个用例记为超限，其余用例在新容器里继续。标准答案留在服务进程，容器收到代码、各用例的标准输入与限制；程序读不到其他用例的输入。

- `--pull=never`、禁网、非 root UID 10001、根文件系统只读、移除全部 Linux capabilities、禁止新增权限。
- 不挂载网站目录、宿主临时目录、Docker socket，也不传入网站环境变量；只有受限的 `/work` 和 `/tmp` tmpfs。
- 每个容器 1 CPU、64 PID、题目指定的内存上限，交换空间不额外增加；编译和执行共用该内存配额。Java 额外设置 JVM 堆、元空间与线程相关参数。Docker 使用系统默认 seccomp 配置，不启用 `unconfined`。
- 编译阶段最多 15 秒；运行阶段执行目录中的 CPU / 墙钟限制，stdout 或 stderr 超过 64 KiB 终止。CPU rlimit 是按进程计量，容器 CPU 配额与墙钟预算同时约束多进程程序。
- 单个请求上限 150 秒，网站默认等待 180 秒。超出总预算属于服务超时，不将没跑完的用例计成答错。网站把用例很多的提交分成多个短请求，每次提交总共最多 10 分钟。
- 完成、异常、取消后都按本任务生成的随机容器名称执行 `docker rm --force`；作答者点「停止」或请求超时后，容器会立即清除，不等程序结束。服务被强制杀死 / 断电时不能执行清理，可用 `docker ps -a --filter label=zhilecto.judge=local` 检查遗留容器；不要用清空所有 Docker 容器的命令。

这是单机个人练习的隔离配置，不宣称具有虚拟机级别的沙箱逃逸防护。公共多租户部署应使用独立虚拟机 / 强隔离运行时，并更新 Docker、内核与编译器。参考 [Docker 容器运行选项](https://docs.docker.com/reference/cli/docker/container/run/)。

## 验证

```sh
npx vitest run --project unit tests/unit/judge-blackbox.test.ts
npx vitest run --project integration-sqlite tests/integration/judge.test.ts
npm run typecheck
npm run lint
# 单独的真实 Docker 编译 / 运行测试（先构建镜像）
npm run judge:test
```

单元测试通过真实本地 HTTP 把网站适配器接入黑盒，再模拟 Judge0 的提交与轮询协议，覆盖通过 / 部分通过 / WA / TLE / CE / RE / OLE、队列状态、乱序结果、损坏响应、内部错误、总超时、未知题目、语言白名单、鉴权、体积限制及并发释放。它们验证本服务协议与判分，不证明底层沙箱隔离有效。部署后还应以真实执行器验证正确程序、错误程序、编译错误、死循环、超额输出与网络访问被拒绝，并检查 worker / cgroups 限制。
