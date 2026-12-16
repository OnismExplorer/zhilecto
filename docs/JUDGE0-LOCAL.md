# Judge0 CE 本地部署与知拾接入

本文说明如何免费自部署 Judge0 CE，并通过仓库的判题网关接入知拾。Judge0 开源自部署无需购买托管 API，但需要自己的计算资源；安装、镜像更新需要联网，准备完成后可在本地运行。

## 先选择执行器

| 方案 | 启动入口 | 适用情况 |
| --- | --- | --- |
| 项目自带 Docker 执行器 | `npm run judge:local` | 单机练习、已有语言工具链、离线判题；无需安装 Judge0 |
| 自部署 Judge0 CE | Judge0 Compose + `npm run judge:start` | 需要 Judge0 的语言环境、异步执行与 worker 队列 |

两套服务可以单独启用，也可组合成 Judge0 优先、项目 Docker 服务回退。选择第一种时直接阅读 [本地 Docker 安装指南](JUDGE.md#本地服务与自动回退)。

本教程的请求链路是：

```text
Next.js → 本项目网关 :4010/run → Judge0 API :2358 → Redis 队列 → Judge0 worker
                                       └→ PostgreSQL 保存提交与结果
```

Judge0 的 `:2358` 不提供本项目的 `/run` 协议，不能直接填入网站的 `JUDGE_URL`。标准答案由项目网关保管，Judge0 仅执行源码和输入。

## 1. 环境与版本

以下命令在独立 Linux 虚拟机的 Bash 中运行，以 Ubuntu 22.04、Docker Engine 和 Compose v2 为例。Windows 用户可在专用 Linux 虚拟机里部署；本教程不保证 Judge0 在 Docker Desktop / WSL2 中直接可用。项目自带的 Docker 执行器已支持 Docker Desktop Linux 模式，两者环境要求不同。

本次编写核对了 [Judge0 CE 1.13.1 发布教程](https://github.com/judge0/judge0/releases/tag/v1.13.1)、该版本发布包和 [配置源码](https://github.com/judge0/judge0/blob/v1.13.1/judge0.conf)。1.13.1 修复了 1.13.0 及更早版本的三项严重漏洞，安装前还需查看 [后续版本](https://github.com/judge0/judge0/releases) 与 [安全公告](https://github.com/judge0/judge0/security/advisories)。本教程固定版本以便说明，不代表其中全部依赖持续获得安全维护。

**官方发布包中 server 和 workers 均使用 `privileged: true`。** 请将它们部署在不含个人资料、网站数据库凭据和其他业务容器的专用虚拟机中。仅设置容器禁网不能消除特权容器的宿主风险，不要把这份官方配置直接部署到日常工作电脑。生产部署应另行评估更新后的执行器和隔离方案。

先确认安装好的工具：

```bash
docker version
docker compose version
stat -fc %T /sys/fs/cgroup
```

1.13.1 的官方 Ubuntu 22.04 教程要求 cgroup v1；如果最后一项输出 `cgroup2fs`，应在这台专用虚拟机按上游要求调整：编辑 `/etc/default/grub`，在现有 `GRUB_CMDLINE_LINUX` 参数中加入 `systemd.unified_cgroup_hierarchy=0`，保留原有参数，执行 `sudo update-grub` 后重启虚拟机。重启后再次检查。不要对 Windows 主机执行这些 Linux 引导命令。

## 2. 下载发布包并设置凭据

在虚拟机、项目仓库之外建立专用目录。需要 `curl`、`unzip`、`openssl` 和 `python3`：

```bash
mkdir -p "$HOME/judge0-local"
cd "$HOME/judge0-local"
curl -fL --retry 3 -o judge0-v1.13.1.zip \
  https://github.com/judge0/judge0/releases/download/v1.13.1/judge0-v1.13.1.zip
unzip judge0-v1.13.1.zip
cd judge0-v1.13.1
chmod 600 judge0.conf
```

分别运行三次 `openssl rand -hex 32`，生成 Redis 密码、PostgreSQL 密码和 API 令牌，在 `judge0.conf` 中找到并修改以下已有键。不要直接把占位符当成凭据，也不要重复追加同名键：

```dotenv
REDIS_PASSWORD=填写第一份随机值
POSTGRES_PASSWORD=填写第二份随机值
AUTHN_HEADER=X-Auth-Token
AUTHN_TOKEN=填写第三份随机值
JUDGE0_TELEMETRY_ENABLE=false
ENABLE_NETWORK=false
ALLOW_ENABLE_NETWORK=false
ENABLE_BATCHED_SUBMISSIONS=true
MAX_SUBMISSION_BATCH_SIZE=20
ENABLE_CALLBACKS=false
ENABLE_ADDITIONAL_FILES=false
ENABLE_COMPILER_OPTIONS=false
ENABLE_COMMAND_LINE_ARGUMENTS=false
COUNT=2
MAX_QUEUE_SIZE=100
```

批量提交必须启用，本项目使用 `/submissions/batch`。`COUNT=2` 只是小规模初始 worker 数量，按虚拟机资源调整。运行时上限由目录与 Judge0 配置共同约束；编译阶段限制还需根据部署版本单独检查。

发布 ZIP 的 Compose 将 Judge0 镜像固定为 `judge0/judge0:1.13.1`；GitHub 同名 tag 下的 Compose 源文件却使用 `latest`。这里使用的是发布 ZIP，请保留确定版本，不混用两份文件；Redis / PostgreSQL 镜像也应根据兼容性与安全更新维护。

将 `docker-compose.yml` 中唯一的 API 端口映射从 `"2358:2358"` 改为 `"127.0.0.1:2358:2358"`。Redis 和 PostgreSQL 不增加宿主端口映射。可用以下脚本校验并完成 API 端口修改：

```bash
python3 - <<'PY'
from pathlib import Path
p = Path('docker-compose.yml')
s = p.read_text()
assert s.count('"2358:2358"') == 1, '请人工核对 Compose 的 API 端口'
p.write_text(s.replace('"2358:2358"', '"127.0.0.1:2358:2358"'))
PY
docker compose config --quiet
```

此脚本仅用于首次修改；重复执行会提示人工核对。`config --quiet` 只检查配置，不打印可能含密码的展开结果。

## 3. 启动并验证真正的编译执行

```bash
docker compose pull
docker compose up -d db redis
docker compose exec -T db sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker compose exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli ping'
```

等待数据库检查成功且 Redis 返回 `PONG`，再启动其余服务；初始化未完成时重新检查，不以固定睡眠时间代替就绪检查：

```bash
docker compose up -d server workers
docker compose ps
docker compose logs --tail=100 server workers
```

通过隐藏输入读取之前填写的 `AUTHN_TOKEN`，然后查询真实语言 ID：

```bash
read -rsp 'Judge0 AUTHN_TOKEN: ' JUDGE0_API_TOKEN; printf '\n'
export JUDGE0_API_TOKEN
curl -fsS -H "X-Auth-Token: $JUDGE0_API_TOKEN" \
  http://127.0.0.1:2358/languages
```

从返回值选择当前实例的 Python 3 ID，然后执行下面的异步冒烟测试。它会真实投递源码、轮询结果并验证输出，能发现“API 启动了但 worker 无法执行”的问题：

```bash
read -rp 'Python 3 language ID: ' JUDGE0_PYTHON_ID
export JUDGE0_PYTHON_ID
python3 - <<'PY'
import json, os, time, urllib.request
base = 'http://127.0.0.1:2358/'
def call(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, headers={
        'Content-Type': 'application/json',
        'X-Auth-Token': os.environ['JUDGE0_API_TOKEN'],
    })
    with urllib.request.urlopen(req, timeout=10) as response:
        return json.load(response)
job = call('submissions?base64_encoded=false&wait=false', {
    'language_id': int(os.environ['JUDGE0_PYTHON_ID']),
    'source_code': 'a, b = map(int, input().split()); print(a + b)',
    'stdin': '2 3\n', 'enable_network': False,
})
deadline = time.monotonic() + 60
while time.monotonic() < deadline:
    result = call('submissions/' + job['token'] + '?base64_encoded=false')
    status = result['status']['id']
    if status > 2:
        if status != 3 or (result.get('stdout') or '').strip() != '5':
            raise SystemExit('执行失败：' + json.dumps(result, ensure_ascii=False))
        print('Judge0 实际运行通过：2 + 3 = 5')
        break
    time.sleep(0.25)
else:
    raise SystemExit('等待 worker 超时，请检查日志与 cgroups')
PY
unset JUDGE0_API_TOKEN JUDGE0_PYTHON_ID
```

这里没有发送标准答案，状态 3 只代表执行成功，因此脚本还检查了输出 `5`。正式判题由项目网关比较私有标准答案。

## 4. 接入知拾判题网关

以下命令在知拾项目根目录执行。网站 / 网关如果运行在 Windows，而 Judge0 在虚拟机，可先使用 SSH 转发，保持虚拟机 API 仅监听回环：

```bash
ssh -N -L 2358:127.0.0.1:2358 你的账号@虚拟机地址
```

保持这个终端运行，再在项目电脑操作；后续 `JUDGE0_URL` 中的 `127.0.0.1` 就通过隧道指向虚拟机。网关与 Judge0 同机部署则无需隧道。

1. 创建 `data/judge/catalog.json`，复制 [示例目录](../services/judge/catalog.example.json)，将题目键替换为网站中编程题的 UUID，并按 `/languages` 的实际返回值修正语言 ID。移除未确认的语言，避免直接沿用另一版本的 ID。
2. 复制 [网关环境模板](../services/judge/.env.example) 为项目根目录 `.env.judge.local`，配置：

```dotenv
JUDGE_SERVICE_TOKEN=另一份独立随机令牌至少32字符
JUDGE_HOST=127.0.0.1
JUDGE_PORT=4010
JUDGE_MAX_CONCURRENT=2
JUDGE_CATALOG_PATH=./data/judge/catalog.json
JUDGE0_URL=http://127.0.0.1:2358/
JUDGE0_TOKEN=与Judge0的AUTHN_TOKEN一致
```

3. 运行 `npm ci`、`npm run judge:start`。网站 `.env.local` 中配置以下内容并重启网站：

```dotenv
JUDGE_PROVIDER=http
JUDGE_URL=http://127.0.0.1:4010/run
JUDGE_TOKEN=与网关的JUDGE_SERVICE_TOKEN一致
```

这里的 `JUDGE_PROVIDER=http` 是网站到项目网关的调用方式，即使 Judge0 也在本地，仍使用这个值；它不表示订阅了收费云服务。Judge0 令牌与网关令牌分别控制两层接口，不要混用。

4. 在该编程题提交正确的两数求和程序，确认全部通过；再提交固定输出 `0`、语法错误和死循环，确认分别得到未全部通过、CE 和 TLE。检查资源限制与禁网行为之后再开放给实际用户。

网关 `/healthz` 只验证网关存活，不能替代上一步的实际执行测试。若同时使用 AI 编程评测，网站 / worker 的 `AI_CODING_CATALOG_PATH` 应指向同版任务目录，启动 `npm run ai-coding:worker`；详细配置见 [AI 编程评测说明](AI-CODING-SETUP.md)。

## 5. 回退、离线与日常维护

- 需要 Judge0 故障时自动使用项目自带执行器：按 [本地回退配置](JUDGE.md#网站配置) 同时配置 `JUDGE_LOCAL_URL` 和独立令牌。只用 Judge0 时无需启动 `judge:local`。
- 离线迁移：在联网机器用 `docker compose config --images` 列出该部署的全部镜像，使用 `docker save` 导出，在相同 CPU 架构的离线主机 `docker load`。同时迁移 Compose 和私有配置，在目标主机重新检查 cgroups；保留历史提交还需备份 PostgreSQL，镜像导出不包含数据库卷。
- 修改 `judge0.conf` 后使用 `docker compose up -d --force-recreate server workers`；Redis / PostgreSQL 密码变更还需同步实际服务和已有数据库角色，不能只改文件。尤其已有数据卷时，`POSTGRES_PASSWORD` 不会自动修改数据库内密码。
- 暂停用 `docker compose stop`，恢复用 `docker compose up -d`。不要随手运行 `docker compose down -v`，它会删除该部署的数据库卷。
- 长时间停在状态 1 / 2：检查 workers 日志、Redis 凭据与队列。状态 13 / Isolate 错误：检查 Linux/cgroups、权限和内核兼容性，不能按答错处理。401：核对 `AUTHN_HEADER` 与令牌。422：核对实际语言 ID 与资源上限。
- 本教程仅完成上游发布包、配置键和项目适配代码的核对，未在本轮启动真实 Judge0 实例；每次部署仍需执行以上冒烟测试和资源隔离验收。项目已有真实 Docker 测试验证的是自带执行器，不能替代 Judge0 验收。
