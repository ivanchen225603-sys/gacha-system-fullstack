# 云端复核记录 · 2026-11-14

基线：`46adf29c341c886ecd0f0c47685a818b050393b5`（合并请求 #1 后的 main）。本次是在云端独立副本核验，不是在用户电脑运行，也不是生产部署。

## 实际结果

| 检查 | 实际结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --offline` | 通过，锁文件未再解析，供应链策略通过；使用已有缓存 |
| `pnpm typecheck` | 通过 |
| `pnpm lint:js` / `pnpm lint:style` | 通过；将原有 6 处颜色字面量替换成同值语义 token，未禁用规则 |
| `pnpm test`（不注入 TEST_*） | 共享包 5 项通过；7 套主题、每套 21 项对比度通过；后端 127 通过 / 8 跳过 |
| 后端 `pnpm --filter @aichar/api-server test`，注入 TEST_DATABASE_URL / TEST_REDIS_URL | 7 个文件、135 通过、0 跳过 |
| `pnpm --filter @aichar/api-server check:multiprocess` | 两个独立 API 进程、72 个 HTTP 请求（含重放）、120 次抽卡；66 批次/流水、120 条记录、余额/保底/幂等/outbox 检查通过 |
| `pnpm exec playwright test`，真实 HTTP + PG + Redis | desktop 42 + mobile 42 = 84 通过，0 跳过 |
| `CI=1 pnpm build:h5` | 通过，存在 Sass legacy API 弃用提示 |
| `CI=1 pnpm build:mp-weixin` | 通过，未作微信实机验收 |
| `node --check tools/demo.mjs` / Compose YAML 与回环端口检查 / `git diff --check` | 通过 |

## 环境和复现差异

- Node.js 24.22.1、pnpm 11.25.0；项目最低 Node 版本同步为 22.13。
- 本次真实服务为隔离临时 PostgreSQL 17.11、Redis 8.0.2，仅回环监听，使用单独测试数据库和 Redis DB / key 前缀。测试期间没有连接已有业务数据。
- E2E 使用 Playwright 1.49.1 安装的 Chromium headless shell；API `STORE_DRIVER=pg`、`RATE_LIMIT=redis`，H5 `VITE_USE_MOCK=0`。mobile 是浏览器视口模拟，并非手机实机。
- 系统 Chromium 曾因云端 UNIX socket 限制启动失败，切换到 Playwright 官方 bundled headless shell 后，84 项全部执行通过。没有跳过断言或修改浏览器安全策略来制造结果。
- 初次安装被当前环境的依赖最短发布期策略阻止；保留安全策略并重新解析锁文件，之后 frozen-lockfile 验证通过。原 PR #1 的锁文件组合与本次并不相同。
- `node --import tsx` 替代非 watch 命令的 `tsx` CLI，避免受限云端不需要的 IPC 管道；watch 开发入口保持原样。
- `CI=1` 使用 uni-app 内置开关跳过更新检测，避免受限环境的网卡枚举错误，未修改 node_modules。
- 新 Compose 演示环境固定 PostgreSQL 17.6 / Redis 7.4.5，**当前云端无 Docker，启动器尚未在 Docker 环境端到端验收**。上述原生服务检查不等同于 Compose 已验收，也不等同于 Windows / Docker Desktop 已实测。

## 本次交付范围

保留核心抽卡、余额、保底、事务、幂等、PostgreSQL 和 Redis。补充求职展示 README、本机隔离演示与测试命令；修复显式前端依赖、E2E 截图路径可移植性；为短信/密码/微信模拟认证加 development/test 环境限制和 10 项回归测试，默认 API 仅监听回环地址。

Kafka relay、Elasticsearch、真实短信和生产部署均不属于本轮。后台 UI 仍有占位页面。模拟登录限制并非完整生产安全认证，默认后台账号、资源许可和生产授权模型仍须另行审查。
