# 部署与运维

从源码在本机运行见 [开发指南](DEVELOPMENT.md)；用 Docker 快速试用见 [README](../README.md#快速开始)。

## 部署方式

知拾是一个 Node.js 应用 + 一个数据库，其余都是可选项。

1. **个人 / 小规模**：SQLite 即可，`DATABASE_DRIVER=sqlite`，把 `SQLITE_PATH` 放在持久化磁盘上。只运行 **一个** 应用进程（写入按进程串行化，实时推送在进程内）。
2. **托管 / 多实例**：PostgreSQL ≥ 15（自建、Supabase、Neon、RDS 等）。创建 schema 所有者与应用角色（参考 `db/bootstrap-local.sql`，强密码，应用角色不授予 `BYPASSRLS`）。多实例之间通过 `LISTEN/NOTIFY` 实时推送。
3. 设置环境变量，执行 `npm ci && npm run db:migrate && npm run build`，运行 `npm start`（`PORT` 可改端口），前置 HTTPS 反向代理并设置 `APP_URL`。反向代理需允许 `/api/events`（SSE）和 `/api/judge/`（判题进度，最长约 10 分钟）的长连接，并且不缓冲它们的响应（两者都已带 `X-Accel-Buffering: no`，判题时每 10 秒发送一次空行保持连接）。
4. 用 `npm run user -- create ...` 创建账号，或开启 GitHub 登录。
5. 运维：`GET /api/health` 在应用与数据库连接正常时返回 200（否则 503），Docker 镜像已据此配置 `HEALTHCHECK`，负载均衡也可用它探活。服务器处理请求时的错误与浏览器上报的内容安全策略拦截记录在「管理后台 → 错误日志」（保留 30 天），错误页显示的「错误编号」可以直接搜索；配置发信后，错误在短时间内明显增多会邮件提醒管理员（`ERROR_ALERT_THRESHOLD`）。「管理后台 → 系统状态」汇总应用版本与提交、数据库版本与大小、未执行的迁移、每个定时任务最近一次的结果、备份，以及邮件、推送、判题、AI、登录方式是否可用（镜像里没有 git，构建时用 `--build-arg APP_COMMIT=$(git rev-parse --short HEAD)` 带上提交号）。经 HTTPS 访问时附带 HSTS。用 `npm run db:backup` 定时做数据库级备份。
6. 费用依赖：一台 Node.js 主机（+ 可选的 PostgreSQL 实例）。可选的第三方服务：GitHub OAuth（免费）、Anthropic API（按量计费，仅在使用 AI 助手时产生费用）。没有分析或追踪 SDK。
7. 持续集成：`.github/workflows/ci.yml` 在每个 PR 与 main 上的推送运行检查、单元 / 集成 / e2e 测试，并构建 Docker 镜像、启动容器（自动迁移）、确认健康检查通过；`.github/dependabot.yml` 每周一提出依赖更新（npm、GitHub Actions、Docker 基础镜像；次要与补丁版本合并为一个 PR，新版本发布满 7 天才提出）。

## 微信云托管 MySQL

选择 MySQL 5.7 或 8.0（8.4 亦可），在同一个应用数据库内创建两个专用账号。应用账号仅授予该库的读写权限。管理账号需要该库的读写、建表、建索引和创建触发器权限。开启了二进制日志的服务器还有一个前提，见下文「MySQL 与二进制日志」。

用根目录 `Dockerfile` 构建。云托管表单的端口填 `3000`，设置 `DATABASE_DRIVER=mysql`、`DATABASE_URL`、`DATABASE_ADMIN_URL`、`DATABASE_MIGRATE_ON_START=1` 和 `APP_URL`。使用控制台提供的 MySQL 内网地址，连接串里的用户名和密码按 URL 规则编码。首次启动成功后，在服务的云端调试终端执行 `node --import tsx scripts/user.ts create --email <邮箱> --password <密码>` 创建账号。

MySQL 8 默认用 `caching_sha2_password` 登录：不走 TLS 时，服务器没缓存密码（例如重启后）的那次登录需要先取服务器的 RSA 公钥。应用默认允许这样做（适合云托管内网）；不可信网络请改用 TLS，在连接串末尾加 `?ssl={"rejectUnauthorized":true}`，或用 `?allowPublicKeyRetrieval=false` 关闭。

MySQL 的账号数据按归属字段读取，通过写保护触发器和外键约束拦截越权写入。跨设备实时通知在同一应用实例内分发，可将云托管实例数上限设为 1。若需要使用附件上传，将 MySQL 的 `max_allowed_packet` 配置为能覆盖所需的单次上传大小。

### MySQL 与二进制日志

MySQL 8.0 及以后（包括 Docker 官方镜像）默认开启二进制日志（`log_bin=ON`）。这时只要 `log_bin_trust_function_creators` 仍为 `OFF`，只有具备 `SUPER` 权限的账号才能创建触发器；只拥有本库 `ALL` 权限的迁移账号会在第一个 `CREATE TRIGGER` 处被拒绝（错误 1419 `ER_BINLOG_CREATE_ROUTINE_NEED_SUPER`）。`npm run db:migrate` 和启动时的自动迁移遇到这个错误，会报出是哪个迁移、哪个触发器，以及服务器当前的这两个参数，然后停止。这些触发器负责拦截越权写入，不能跳过。

这需要由数据库管理员在目标环境里处理，二选一：

- **预先应用迁移**：管理员用有权创建触发器的账号执行一次迁移，`DATABASE_ADMIN_URL=<管理员连接> npm run db:migrate`。已经建好的表和触发器会跳过，迁移从中断处续上。之后 `DATABASE_ADMIN_URL` 和 `DATABASE_URL` 仍然使用原来的最小权限账号。触发器的 `DEFINER` 是执行迁移的那个账号，删除该账号会让相关写入报错，所以要保留它。以后升级时，凡是新增了触发器的迁移都按同样方式由管理员执行。
- **在服务器层面放行**：管理员在服务器配置（云数据库在控制台的参数设置）里把 `log_bin_trust_function_creators` 设为 `ON`，然后用原迁移账号重新运行迁移。这是整台实例的设置，请评估它对实例上其他库的影响。

应用不会修改任何全局参数，也不需要用 `root` 作为日常账号。云托管等无法拿到 `SUPER` 的环境，请按平台说明开通触发器创建权限，或者设置上面的参数。

## 环境变量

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
| `SUPPORT_CONTACT` | 可选：管理员的联系方式（邮箱、网址或任意文字，如微信号）。未配置邮件时显示在「找回密码」页，邮箱和网址可直接点开；不设置时只提示联系管理员 |
| `ERROR_ALERT_THRESHOLD` | 可选：15 分钟内服务器错误达到这个数量时给所有管理员发邮件汇总（默认 10，`0` 关闭；需要发信配置）。每小时最多一封，多个应用进程只发一次；内容安全策略上报不计入 |
| `CSP_MODE` | 可选：页面内容安全策略 `enforce`（默认）/ `report-only` / `off`。每个请求生成新的 nonce，脚本只能由带 nonce 的脚本加载；被拦截的内容记录到「管理后台 → 错误日志」 |
| `BACKUP_DIR` / `BACKUP_KEEP` / `BACKUP_DATABASE_URL` | 可选：`npm run db:backup` 的目录（默认 `./backups`）、保留份数（默认 14），以及 PostgreSQL 的只读备份角色（见下文「数据库级备份」） |
| `BACKUP_S3_ENDPOINT` / `BACKUP_S3_BUCKET` / `BACKUP_S3_ACCESS_KEY_ID` / `BACKUP_S3_SECRET_ACCESS_KEY` | 可选：把每份数据库备份上传到 S3 兼容的云存储，四项都要设置。另有 `BACKUP_S3_REGION`、`BACKUP_S3_PREFIX`、`BACKUP_S3_KEEP`、`BACKUP_S3_PATH_STYLE`（见下文「上传到云存储」） |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 可选：开启 GitHub 登录。回调地址 `<APP_URL>/api/auth/github/callback` |
| `GITHUB_SIGNUP` | `open`（默认，首次登录自动注册）/ `allowlist`（只允许 `GITHUB_ALLOWED_LOGINS` 列出的账号）/ `off` |
| `AI_API_KEY` | 可选：Anthropic API 密钥，开启 AI 助手（也可用 `ANTHROPIC_API_KEY`）；`AI_MODEL` 默认 `claude-opus-5-5` |
| `ATTACHMENT_QUOTA_MB` | 可选：每个账号的附件空间，默认 500 |
| `COOKIE_SECURE` | 可选：生产环境默认 Secure Cookie；仅内网纯 HTTP 部署时设为 `false` |
| `PUSH_VAPID_PUBLIC_KEY` / `PUSH_VAPID_PRIVATE_KEY` | 可选：学习提醒（Web Push）的密钥。用 `npx tsx scripts/push-keys.ts` 生成；未设置时单实例会在 `data/vapid-keys.json` 自动创建，**多实例部署必须设置** |
| `PUSH_SUBJECT` | 开启学习提醒时应设置：推送服务可以联系到你的地址，`mailto:能收信的邮箱` 或 `https://公网网址`。**Safari（web.push.apple.com）会拒绝 `.local`、`localhost`、内网等无法联系的地址**，表现为订阅成功但发送时 HTTP 403 `BadJwtToken`。未设置时依次尝试 `SUPPORT_CONTACT`（须为公网域名的邮箱）和 `https://` 的 `APP_URL`，都不可用就不发送，并在日志和「发送测试通知」里说明原因；设置了但格式不可用时不会改用推断值。修改后无需重新订阅 |
| `REMINDERS_DISABLED` / `CRON_SECRET` | 可选：`REMINDERS_DISABLED=1` 关闭进程内的提醒调度（每 5 分钟）；改用外部定时任务时以 `Authorization: Bearer <CRON_SECRET>` 调用 `POST /api/cron/reminders`（同一次调用也检查是否需要发错误提醒，并清理超过保留时间的操作日志） |
| `JUDGE_PROVIDER` / `JUDGE_URL` / `JUDGE_TOKEN` | 可选：远程编程题判题服务（`http`），可用仓库提供的私有 Judge0 网关；见 [判题部署指南](JUDGE.md) |
| `JUDGE_LOCAL_URL` / `JUDGE_LOCAL_TOKEN` | 可选：本机独立 Docker 判题服务；远程超时或故障时自动回退，也可仅启用本地判题。两者均未配置时，练习中的 JavaScript / TypeScript / Python 在浏览器中判题，其他语言自评 |
| `JUDGE_REMOTE_TIMEOUT_MS` / `JUDGE_LOCAL_TIMEOUT_MS` | 可选：远程 / 本地请求等待上限；启用本地回退时默认 8,000 / 180,000 毫秒 |

`.env.test` 与 `.env.e2e` 只包含本地测试库的默认口令，已提交到仓库；真实凭据不要提交。

## 备份与恢复

- “管理 → 备份与导出 → 完整备份（ZIP）”从一致性快照导出 `backup.json`（`schema_version: 3`）与 `attachments/`：专题、标签、题目（含题型、选项与答案）、知识、关联、自评与重置记录、复习状态、知识卡片、学习计划、已结束的模拟面试与考试、错题本、偏好与复习算法设置，以及全部图片和录音。v1 / v2 备份仍可恢复。
- 不包含：认证数据（密码、会话、GitHub 绑定）、未结束的练习与进行中的考试、设备上的草稿与离线题包、未确认的 AI 草稿、共享题库本身（已复制到私人题库的题目照常包含）。
- ZIP 导出与恢复统一限制为 **600 MB**，覆盖默认 500 MB 附件空间及 50 MB JSON。导出前也检查恢复协议的 5,000 道题、1,000 条知识点、100,000 条题目自评与 100,000 条知识自评等上限；超限会明确拒绝下载并提示使用数据库级备份，避免交付无法恢复的文件。自定义更大附件配额不会自动提高备份上限。
- 大备份上传逐块限制总字节并写入临时文件；ZIP 解压在独立 Worker 中进行。下载先逐附件生成临时一致性快照，再按背压输出 ZIP（附件与 JSON 均不重压缩）；每进程同时接纳一个备份任务，下载取消或失败时清理临时文件，未读取的快照最多保留 10 分钟。部署需提供可写的系统临时目录及足够磁盘空间。
- **空账号**：校验后单事务写入，重新生成全部 ID，逐表核对数量，不一致整体回滚。**已有内容的账号**：题目按 external_id 或题干、知识点按标题匹配，重复项可跳过 / 覆盖 / 保留两份（保留现有学习记录），专题与标签按名称合并，相同附件只存一份。
- **备份监控**：`db:backup` 每次运行都会记下结果，在「管理后台 → 系统状态」显示最近一次成功的时间、文件与大小；超过设定时间（默认 48 小时，可在该页修改或关闭）没有新备份，或最近一次失败时，给有「系统状态」权限的管理员发邮件，每天最多一封（需要发信配置）。从未记录过备份的站点只在页面上提示，不发邮件。脚本用 `DATABASE_ADMIN_URL`（SQLite 用 `SQLITE_PATH`）写入记录，写不进去时备份仍算成功。
- **维护模式**：升级、迁移或更换数据库前，在「管理后台 → 站点设置 → 维护模式」开启，网站变成只读，避免期间的修改丢失；完成后在同一处关闭。登录、退出和找回密码不受影响（会写入会话等少量数据），浏览页面也可能更新「最近查看」这类记录，所以需要完全静止的数据时仍要停止应用。后台打不开时可以直接改数据库：`UPDATE system_settings SET maintenance = false, maintenance_at = NULL WHERE id = 1;`（这样关闭不会给进行中的考试补回时间）。
- **数据库级备份**：`npm run db:backup`（`--dir`、`--keep` 可覆盖 `BACKUP_DIR` / `BACKUP_KEEP`）。SQLite 用 `VACUUM INTO` 在运行中取一致快照并 gzip；PostgreSQL 用 `pg_dump --format=custom`；MySQL 用 `mysqldump --single-transaction` 并 gzip。每份备份先校验（`integrity_check` / `pg_restore --list` / 结束标记）、以临时文件名写入、完成后再改名，最后只保留最新的若干份。密码经环境变量传给 `pg_dump` / `mysqldump`，不出现在进程列表里。
  - PostgreSQL 的所有业务表都强制行级安全（连表的所有者也受限），所以 `pg_dump` 需要一个可以绕过它的**只读**角色：`CREATE ROLE zhilecto_backup LOGIN PASSWORD '…' BYPASSRLS; GRANT pg_read_all_data TO zhilecto_backup;`（PostgreSQL 14+，`db/bootstrap-local.sql` 已包含），并设置 `BACKUP_DATABASE_URL`。
  - 定时执行：例如 cron `15 3 * * * cd /srv/zhilecto && npm run db:backup >> backups/backup.log 2>&1`。只放在同一台服务器上的备份防不住硬盘损坏，建议同时上传到云存储。
  - **上传到云存储**：设置 `BACKUP_S3_*` 后，每次 `db:backup` 都会把备份上传到 S3 兼容的存储（AWS S3、Cloudflare R2、MinIO、阿里云 OSS、腾讯云 COS 等），核对大小，再删掉那里超出份数的旧备份（`BACKUP_S3_KEEP`，默认 30，`0` 表示全部保留；只删除本脚本命名的文件）。大于 32 MB 的备份分段上传，网络或服务暂时出错会重试两次。
    - `BACKUP_S3_ENDPOINT` 填服务地址，不含存储桶名：AWS `https://s3.<区域>.amazonaws.com`，R2 `https://<账号 ID>.r2.cloudflarestorage.com`（`BACKUP_S3_REGION=auto`），阿里云 `https://oss-<区域>.aliyuncs.com`（区域填 `oss-<区域>`），腾讯云 `https://cos.<区域>.myqcloud.com`，MinIO `http://minio:9000`。公网地址必须是 `https://`。
    - 备份包含全站数据：请用单独的**私有**存储桶，密钥只授予这个桶的读、写、删除和列出权限。多个站点共用一个桶时，每个站点设置不同的 `BACKUP_S3_PREFIX`，否则会互相清理。
    - 上传失败时，本机的备份仍然保留，命令以失败结束，「系统状态」显示原因，并按「备份监控」的设置发邮件。
    - 验证范围：签名与 AWS 官方库（botocore）的结果一致，并在开启签名校验的 S3 模拟服务上实际上传过；没有连接过上述各家的真实服务，首次设置后请运行一次并在云存储控制台确认。
  - 恢复：PostgreSQL `createdb -O zhilecto_owner zhilecto && pg_restore -d zhilecto <文件>.dump`；SQLite 停止应用后 `gunzip -c <文件>.db.gz > data/zhilecto.db`（删掉旧的 `-wal` / `-shm`）；MySQL `gunzip -c <文件>.sql.gz | mysql <库名>`。
