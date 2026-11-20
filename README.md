# 抽卡系统 · 全栈求职作品

一个可运行、可解释、可复现的抽卡业务项目：**Vue 3 / uni-app 用户端 + NestJS API + PostgreSQL 事务 + Redis 限流**。
重点展示余额一致性、保底规则、重复请求处理、共享接口契约和真实 HTTP 联调，不以堆叠中间件作为完成度标准。

> 这是开发演示，不是可直接上线的商业产品。短信、密码和微信登录目前都是模拟验证；不发送短信，不处理真实付款。请勿将演示环境暴露到公网。

## 先看这条闭环

登录演示账号 → 选择卡池 → 单抽 / 十连 → 查看结果与余额 → 查询抽卡历史和保底进度。

- **真实后端**：H5 通过 HTTP 调用 NestJS，`VITE_USE_MOCK=0`，不是前端 mock 自转。
- **真实存储**：PostgreSQL 在用户维度加事务锁，余额、保底、幂等键、记录和 outbox 同事务提交。
- **重复请求**：相同用户和请求标识返回已有批次，避免重复扣费。
- **真实限流**：Redis 同时按用户和 IP 计数；抽卡接口规则更严格，超限返回 429。
- **契约与鉴权**：共享 Zod schema；JWT access / refresh、注销及密钥轮换。
- **验证**：HTTP 用例、PG 双实例一致性、Redis 用例、多进程检查，以及桌面 / 手机尺寸的 Playwright 流程。

## 本机快速体验

需要 Node.js 22.13+（推荐 `.nvmrc` 的 24.22.1）、pnpm 11.25.0，以及带 Compose v2（支持 `--wait`）的 Docker。Windows 可使用 Docker Desktop 的 Linux containers 模式。

```bash
pnpm install --frozen-lockfile
node tools/demo.mjs
```

首次启动会下载 PostgreSQL 和 Redis 官方镜像。打开 **http://127.0.0.1:5173**：

- 手机号：`13800008888`
- 验证码：任意 4–6 位数字，例如 `123456`，**只是演示，不发送短信**。
- 默认会创建演示数据；重启不会自动清空。

启动器只在子进程中设置配置，不生成或覆盖你的 `.env`，不连接你已有的数据库。使用独立 Compose 项目 `gacha-portfolio-demo`：

| 组件 | 本机地址 | 用途 |
| --- | --- | --- |
| H5 | `127.0.0.1:5173` | 用户端，真实 HTTP 模式 |
| 后台 | `127.0.0.1:5174` | 最小运营演示，真实 HTTP 模式 |
| API | `127.0.0.1:3000` | NestJS 开发服务 |
| PostgreSQL | `127.0.0.1:55432` | `gacha_demo` 演示库、`gacha_test` 测试库 |
| Redis | `127.0.0.1:56379` | db 0 演示限流、db 15 测试 |

端口占用时先结束自己的旧演示进程，不要删除其他服务。数据库容器仅发布到本机回环地址；开发密码 `local-demo-only` 仅用于这个隔离演示，禁止复用于真实服务。API 的模拟登录只允许 development / test。

**退出：** Ctrl+C 结束本次启动的 API、H5 与后台；数据库容器及数据保留。停止容器但保留数据：

```bash
node tools/demo.mjs stop
```

默认操作不删除 volume。不要为“重新开始演示”随意执行 `docker compose down -v`。

### Windows 本机服务启动

已安装 PostgreSQL 和 Redis 时，可以直接启动，无需 Docker。在仓库根目录运行：

```powershell
pwsh -NoProfile -File ./tools/demo-windows.ps1 -PostgresBin 'D:/PostgreSQL/18/bin' -RedisBin 'E:/redis'
```

按实际安装目录填写两个参数。启动器在 `%LOCALAPPDATA%/AICar/gacha-demo` 准备独立 PostgreSQL 数据和 Redis 进程，监听地址与上表一致。原生服务的测试库名为 `gacha_demo_test`。默认体验账号的余额、收藏和抽卡记录存入 `gacha_demo`，再次启动时保留。Ctrl+C 结束应用进程后，本机 PostgreSQL 和 Redis 继续运行。

运营后台 `http://127.0.0.1:5174` 使用本地演示账号 `admin` / `admin123`。HBuilderX 和微信开发者工具要使用同一后端，在 `apps/user-uniapp/.env.development.local` 设置 `VITE_USE_MOCK=0` 和 `VITE_API_BASE=http://127.0.0.1:3000` 后重新编译。Android 模拟器可用 `adb -s <设备序列号> reverse tcp:3000 tcp:3000` 把设备的本地端口转发到开发电脑。微信开发者工具可导入联调包在本地模拟器验证。

## 复现测试

### 不需要数据库的检查

```bash
pnpm gen:tokens
pnpm typecheck
pnpm --filter @aichar/admin-web typecheck
pnpm lint
pnpm test
pnpm build:h5
pnpm build:admin
pnpm build:mp-weixin
```

压测（不需要数据库，自己起内存驱动的 API 子进程）：

```bash
pnpm bench:draw                 # 约 1 分钟，产出真实 RPS / P50 / P95 / P99
```

未配置 `TEST_DATABASE_URL` / `TEST_REDIS_URL` 时，相关集成用例会显示 **skipped**，不代表已验证数据库或 Redis。H5 / 小程序编译通过也不等于手机端实机验收。

### 数据一致性对账（需要真实 PostgreSQL）

```bash
STORE_DRIVER=pg DATABASE_URL=postgres://... \
  pnpm --filter @aichar/api-server check:reconcile
```

只跑 SELECT，**不改任何数据**，可以安全地对着演示库跑。它逐项核对 7 条不变量：
流水链前后衔接（`balanceAfter[i] == balanceAfter[i-1] + changeAmount`）、钱包终值 = 最后一条流水余额、
余额非负、批次抽数 = 记录数、保底计数 = 该共享组实际抽数、抽卡记录能追到批次、
同用户同 `requestId` 只有一条批次（幂等闸门没被击穿）。

退出码：`0` PASS / `1` 发现不一致（明细打印出来）/ `2` 无法执行。
想验证它真的会"咬人"，看 [`test/reconcile.spec.ts`](apps/api-server/test/reconcile.spec.ts)：
每个检查项都配了一个"故意弄坏数据必须报 FAIL"的反向用例。

> 为什么不用「钱包余额 == Σ流水」这个更直觉的判据：种子直接给演示账号写期初余额、没有对应流水，
> 所以绝对和天然不成立。改用"流水链递推 + 钱包终值"这两个**不需要基线**的判据，
> 能抓住真正的事故（绕过 `AssetService` 直接改余额、并发丢更新、事务回滚后不一致）。
> 已知盲区：从未产生过流水的币种无法校验终值——报告里会写明实际比较了多少个账户币种。

### 真实 PostgreSQL + Redis

```bash
node tools/demo.mjs test
```

此命令启动同一组隔离容器，后端测试只连接 `gacha_test`。**PG 用例会 DROP 并重建该测试库的 public schema**，不能改成业务数据库。演示库 `gacha_demo` 不受这一步影响；Redis 测试使用自己的 key 前缀。

### 桌面和手机尺寸的完整交互

先关闭正在运行的演示，释放 3000 / 5173 / 5174，然后执行：

```bash
pnpm exec playwright install chromium
node tools/demo.mjs e2e
```

启动器会设置 `VITE_USE_MOCK=0` 并启动 API/H5/后台，依次运行用户端及后台专用 Playwright 套件。E2E 会重置隔离演示库里的演示账号 `u_10001`，不要在验收期间手工操作同一个账号。截图默认写入项目 `test-results/artifacts`；这些不是生产用户数据。

历史一轮合并前的记录是后端 125 项和 H5 84 项通过（详见 [云端复核记录](docs/cloud-verification-20261114.md)）。这是历史测试记录，不替代你在当前版本上的运行结果。以本次命令输出中的 passed / failed / skipped 为准。

### 上一轮云端核验（2026-11-14）

在隔离临时 PostgreSQL 17.11 和 Redis 8.0.2 上，后端 **135/135** 项通过（含新增 10 项模拟认证边界测试）；两个独立 API 进程的 120 次抽卡检查通过，余额、保底、流水链与重复请求检查均通过。

`VITE_USE_MOCK=0`、真实 PostgreSQL / Redis 下，Playwright 桌面 42 项 + 手机尺寸 42 项，**84/84 通过**。类型检查、JS / 样式 lint、共享模块测试、7 套主题对比度测试，以及 H5 / 微信小程序编译均通过。受限云端编译使用 `CI=1` 跳过 uni-app 的更新检测；未修改依赖代码或放宽安装安全策略。

执行环境为 Node.js 24.22.1 / pnpm 11.25.0。原锁文件中的部分依赖被当前环境的最短发布期安全策略拒绝，已在不降低安全策略的前提下重新解析合规锁文件；不要把原 PR 的依赖组合与本次组合混为一谈。当前结果来自云端工作副本，不是用户电脑上的实测。详细命令、环境与限制见 [云端复核记录](docs/cloud-verification-20261114.md)。

> 新增 Compose 启动器目前完成静态检查；尚未在提供 Docker 的环境端到端运行。真实 PG/Redis 检查不等于 Docker 启动器已验收。

## 持续集成与本轮演示记录

[Portfolio CI](.github/workflows/portfolio-ci.yml) 在 PR、main 或本轮 `cloud/admin-config-closure-20261114` 分支推送或 Actions 手动运行时执行：锁文件安装 → tokens / lint / typecheck → 隔离 PG/Redis 全仓测试 → H5、后台、小程序构建 → 双进程 120 抽一致性检查 → 真实 API 的用户端与后台浏览器验收。只申请 `contents: read`，不使用生产 secret、不部署，不修改线上数据；浏览器产物保留 7 天。

CI 在独立 service containers 中创建 `gacha_test`（允许测试重建 schema）与 `gacha_demo`（浏览器演示）；用 `node tools/demo.mjs e2e-services` 复用同一启动流程，不再启动第二套 Docker。这个模式仅适用于已经按上述固定端口准备好的隔离服务，不能指向业务库。完整步骤见 [CI 与演示验收](docs/portfolio-ci.md)。

上一节为上一轮结果。本轮云端隔离验收：后端 142/142、用户端 84/84、后台 22/22、双进程 120 抽检查通过；类型、lint 与三端构建通过。详见 [后台与配置闭环验收](docs/admin-config-verification-20261114.md)。远端 CI 状态仍以该提交的 Actions 实际运行记录为准。

后台支持卡池编辑/发布/下线、流水检索与重放、规则模拟及审计。新抽卡必须携带展示时的报价版本，缺失或后台改价后过期都不会扣款；提示刷新后需要用户再次确认。已结算的旧请求仍可不带版本幂等回放，未升级的旧客户端不能再发起无版本新抽卡。

### 实录演示

[后台演示视频（WebM）](docs/demo/admin-demo.webm) · [手机尺寸截图](docs/demo/admin-pools-mobile.png)

![真实后端规则实验室](docs/demo/admin-simulate-desktop.png)

## 架构与面试讲解入口

```text
uni-app H5 ── HTTP / 共享 Zod 契约 ── NestJS
                                         ├─ Redis：限流计数
                                         └─ PostgreSQL：业务权威数据
                                            用户锁 + 事务
                                            余额 / 保底 / 幂等 / 抽卡记录 / outbox
```

| 要讲清楚的问题 | 源码入口 |
| --- | --- |
| 两个进程同时抽卡，为什么不会重复扣费？ | [PG 工作单元](apps/api-server/src/infra/pg/uow.ts)、[双实例测试](apps/api-server/test/pg.spec.ts)、[多进程脚本](apps/api-server/scripts/multi-process-check.ts) |
| **数据一致吗？怎么证明？** | [对账工具](apps/api-server/src/infra/reconcile.ts)（`check:reconcile`）+ [反向用例](apps/api-server/test/reconcile.spec.ts)：7 条不变量，故意弄坏数据必须报 FAIL |
| **能扛多少 QPS？** | [压测脚本](tools/bench-draw.mjs) + [实测基线](docs/perf-baseline.md)：本机实测值，**不是**架构文档里的 5000 QPS 目标值 |
| 保底与抽卡规则怎么验证？ | [抽卡测试](apps/api-server/test/draw.spec.ts)、[游戏配置](packages/game-config) |
| Redis 故障时会怎样？ | [限流实现](apps/api-server/src/common/rate-limit.ts)：当前 fail-open，允许继续请求；余额一致性仍由 PG 保证。该选择不等于没有滥用风险。 |
| 如何避免前后端字段不一致？ | [共享 schema](packages/shared/src)、[API 包络](apps/api-server/src/common/envelope.ts) |
| 模拟登录会不会被误当成真实鉴权？ | [AuthService](apps/api-server/src/modules/auth/auth.service.ts)、[环境边界测试](apps/api-server/test/mock-auth.spec.ts) |
| 测试有没有绕过真实后端？ | [H5 交互测试](e2e/h5-interaction.spec.ts)、[启动器](tools/demo.mjs) |

## 已实现 / 未实现 / 明确不做

> 求职作品最容易踩的坑不是"功能少"，而是"说了没做"。这一节把边界写死，避免误读。

### ✅ 已实现（有代码、有测试、可复现）

| 能力 | 入口 |
| --- | --- |
| 抽卡事务闭环：余额 / 保底 / 幂等 / 抽卡记录 / outbox **同事务提交** | [PG 工作单元](apps/api-server/src/infra/pg/uow.ts) |
| 用户维度串行化（跨进程）：`pg_advisory_xact_lock` | [uow.ts](apps/api-server/src/infra/pg/uow.ts) |
| 四层幂等：客户端 requestId → `draw_idem` → `uk_batch_idem` → 已结算回放 | [draw.service.ts](apps/api-server/src/modules/draw/draw.service.ts) |
| 弱网回查（PENDING → DONE 三态）与独立回查页 | [retry.vue](apps/user-uniapp/src/pages/draw/retry.vue) |
| Redis 令牌桶限流（多桶原子扣减，fail-open 有取舍说明） | [rate-limit.ts](apps/api-server/src/common/rate-limit.ts) |
| 共享 Zod 契约（10 个域，前后端同一份） | [packages/shared/src/schema](packages/shared/src/schema) |
| 三端一套代码：H5 / 微信小程序 / App 均能构建 | `pnpm build:h5` / `build:mp-weixin` / `build:app` |
| 7 套主题 + WCAG 对比度门禁（21 组 × 7 主题 ≥4.5:1） | [packages/design-tokens](packages/design-tokens) |
| 空态 / 错态 / 骨架屏四态，覆盖 29/30 页 | [AsyncState.vue](packages/ui/src/base/AsyncState.vue) |
| 卡池配置版本化 + 历史流水按旧价重放 | [admin-config.service.ts](apps/api-server/src/modules/admin/admin-config.service.ts) |
| **数据一致性对账**（7 条不变量，CI 里跑） | [reconcile.ts](apps/api-server/src/infra/reconcile.ts) + [反向用例](apps/api-server/test/reconcile.spec.ts) |
| **实测性能基线**（autocannon，可复现） | [perf-baseline.md](docs/perf-baseline.md) + [bench-draw.mjs](tools/bench-draw.mjs) |
| **Prometheus 指标端点** | `GET /metrics`（[metrics.controller.ts](apps/api-server/src/modules/metrics/metrics.controller.ts)） |
| 真实 PG/Redis 的 CI + 浏览器 E2E | [portfolio-ci.yml](.github/workflows/portfolio-ci.yml)、[e2e/](e2e) |

### ⚠️ 规划了但**未实现**（架构文档里的目标态，不是代码现状）

`5000 QPS / P99<150ms` 容量结论 · autocannon / k6 压测门禁 · Prometheus + Grafana + Loki · Kafka 投递进程（只有 outbox 表）· Elasticsearch 检索 · MySQL 64 分表 · `openapi/` 生成链路 · `packages/shared/src/machine` 抽卡状态机 · 三端视觉回归 diff。

这些都写在 [原架构方案](docs/01-architecture-tech-plan.md) 里，属**设计讨论材料**，本文档不代表已交付。取舍理由见 [功能取舍与路线](docs/04-portfolio-roadmap.md)。

### ❌ 明确不做（个人作品，非商业产品）

真实支付通道 · 实名三要素核验 · 真实短信 / 微信登录 · 活动 / 签到 / 运营位 · 消息推送 · 社交好友 · 灰度流量分组 · 后台审批流 / MFA · 多语言。

**理由**：这些是合规与运维责任，不是技术深度展示面。个人项目不背这个责任，写清边界比做一半更有说服力。

### 后台范围

后台是**最小演示**：4 个页面（卡池 / 流水 / 模拟 / 审计）。卡牌库、保底规则、库存、看板、RBAC 这几组接口后端已实现并有权限校验，但**没有界面**，属 API-only，不算功能缺失。

## 素材与许可

本项目**已移除所有第三方 IP 卡面素材**（早期原型阶段的版权图片已从仓库删除，原文件备份在仓库外）。
当前所有卡面走 [`CardPlaceholder`](packages/ui/src/card/CardPlaceholder.vue) 的几何 / 抽象占位，
不绑定任何题材或 IP。发布前无需再核查卡面授权。

## 其他边界

- **Kafka 暂缓**：当前只有 PostgreSQL outbox 表，**没有投递进程**。
  旧的 MySQL / Redis Lua / Kafka 路线参考实现已移到 [docs/reference/legacy-mysql-lua](docs/reference/legacy-mysql-lua)，
  并明确标注"不参与构建、不是现网链路"。
- **短信保持模拟**：密码和微信入口同样是模拟，不宣称生产认证已完成。
- 当前没有生产容量、可用性、灾备或支付合规结论。公开部署前还需真实认证、默认账号治理与安全审查。

完整接口与部署参考见 [后端 README](apps/api-server/README.md)。
