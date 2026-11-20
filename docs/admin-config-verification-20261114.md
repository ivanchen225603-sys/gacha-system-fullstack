# 后台与配置闭环验收 · 2026-11-14

基于上一轮交付 `a766cf18859fd8da9982326057a658b0bc3b78c1`。仅在隔离云端测试，不合并 main、不部署生产。

## 交付内容

- 最小真实 HTTP 后台：登录、卡池编辑/发布/下线、流水按用户或 requestId 检索、重放、规则模拟、审计详情。
- 编辑保存使用乐观版本校验；发布形成持久化快照。用户端展示、支付价格、保底与抽卡读取同一个请求级快照。PostgreSQL 使用配置共享锁 → 用户锁的统一顺序，发布取配置排他锁。
- 新批次和记录保存实际 poolVersion / ruleVersion；批次保存引擎配置与保底快照，历史重放不使用后来发布的新规则。旧 v1 记录明确标注静态兼容来源，缺失快照的未知历史版本不臆测重放。
- 先检查幂等批次，再检查当前卡池状态，所以已成功请求在下线后仍可回放，但新请求不会扣费。
- 新 H5 提交 expectedPoolVersion；价格或规则已变更时拒绝扣款、刷新报价，用户需重新确认，不自动重试。旧已结算请求仍先走幂等回放。后续版本已收紧：新请求缺少版本同样拒绝且不扣款，仅已结算旧请求允许无版本幂等回放。参见后端 README 的迁移说明。
- 本轮明确不做十连折扣和灰度发布：十连必须等于单价的十倍；GRAY 请求拒绝，后台不显示灰度按钮。已发布卡池不能更换保底组，避免变相重置用户进度。
- 概率公示改为当前发布规则的固定 seed、100000 抽模拟估计，不再套静态 1.600%；保底曲线明确标注为规则曲线，不冒充模拟历史轨迹。

## 核验环境与命令

Node.js 24.22.1 / pnpm 11.25.0；原生隔离 PostgreSQL 17.11 / Redis 8.0.2。测试库与演示库分离，测试需要的 DROP public 只发生在独立测试库。API、H5、后台只监听回环地址，H5 使用 VITE_USE_MOCK=0。

- `pnpm install --frozen-lockfile --offline`：通过，已有缓存，不重解析锁文件。
- `pnpm gen:tokens`、`pnpm lint`、`pnpm typecheck`、`pnpm --filter @aichar/admin-web typecheck`：通过。
- `CI=1 pnpm build:h5`、`pnpm build:admin`、`CI=1 pnpm build:mp-weixin`：通过。
- 后端真实 PG/Redis：9 个文件、142/142 通过，0 跳过。含 6 项新增 HTTP 配置测试和 1 项 PostgreSQL 跨实例/服务重启测试。
- 双进程检查：120 抽、余额/保底/流水/重放与 outbox 一致性通过。

- 用户端真实后端浏览器验收：桌面 42 + 手机尺寸 42，共 84/84 通过。
- 后台真实 API 验收：桌面 11 + 手机尺寸 11，共 22/22 通过，包括取消、重复点击、浏览器前进/后退、查询、重放和审计。
- 已登录演示录屏和桌面/手机截图可由 `DEMO_RECORD=1` 复现；录像不展示登录凭据。

## 复现与限制

运行方式见根 README、`tools/demo.mjs` 与 `docs/portfolio-ci.md`。GitHub Actions 使用单独 service containers，版本 PostgreSQL 17.6 / Redis 7.4.5，与本轮原生云端服务版本不同；远端 CI 结果应以该提交实际运行记录为准。

云端没有 Docker，因此 Compose 端到端和 Windows Docker Desktop 未实测；微信小程序只编译，未实机验收。后台 Element Plus 全量包产生大于 500 kB 的构建提示，Sass 有 legacy API 弃用提示，未屏蔽这些提示。此项目仍为本地求职演示，不是生产认证、支付或商业运营系统。
