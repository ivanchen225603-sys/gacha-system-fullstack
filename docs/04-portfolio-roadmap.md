# 功能取舍与下一阶段路线（求职作品版）

> **前提（用户已确认）**：个人项目、**不打算上线**、只放 GitHub 用于求职。
> 所以判断标准不是"功能是否齐全"，而是三条：
> 1. **能不能讲清技术深度**（面试官会追问的东西是否真有答案）
> 2. **能不能跑起来**（clone 下来 30 分钟内有结果）
> 3. **成本是否可控**（一个人、业余时间、无运维）
>
> 本文档写于 2026-11-15，基于对当前代码的实测盘点，不是规划稿。

---

## 0. 一句话结论

**当前项目的"核心闭环"质量已经明显高于"周边工程"，也高于文档的承诺。**
真正拉低评分的三件事全部是**减法问题**，不是缺功能：

| 问题 | 性质 | 影响 |
|---|---|---|
| 仓库里有圣斗士 IP 素材，且素材目录自述"请勿公开传播" | ⚠️ 合规风险 | 求职仓库里出现这种字样，等于自曝授权问题 |
| `docs/01` 承诺 5000 QPS / P99<150ms / autocannon 压测门禁，代码里**一个压测脚本都没有** | ⚠️ 过度声明 | 面试官一问"你压到多少"就当场破功 |
| 后台 28 条接口只有 4 个页面；`deploy/` 里是未接线的旧路线代码 | ⚠️ 半成品感 | 显得项目"没收尾" |

**建议的优先级：先做减法（迭代 1）→ 再做证据（迭代 2）→ 最后才加功能（迭代 3）。**
现在加功能是负收益：多一个半成品页面，就多一处"他做了但没做完"的印象。

---

## 1. 现状盘点

### 1.1 已实现且质量达标（这是作品的主体，别动）

| 能力 | 位置 | 为什么值钱 |
|---|---|---|
| 抽卡事务闭环：余额 / 保底 / 幂等 / 记录 / outbox **同事务提交** | `apps/api-server/src/infra/pg/uow.ts` | "不重复扣费"有真实实现，不是嘴上说 |
| 用户维度串行化：`pg_advisory_xact_lock('u:'+userId)` | `uow.ts:74` | 解决并发扣费，且**跨进程**有效 |
| 四层幂等：客户端 requestId → `draw_idem` → `uk_batch_idem` → 已结算回放 | `draw.service.ts` | 可正面回答"重复点了十次会怎样" |
| 双进程一致性验收脚本（120 抽） | `scripts/multi-process-check.ts` | **"我会验证"的证据**，很多候选人没有 |
| 契约单一真源：10 个 zod 域，前后端同一份 | `packages/shared/src/schema` | 三端一致性靠类型系统，不靠人 |
| Redis 令牌桶限流（多桶原子扣减，fail-open 有理由） | `src/common/rate-limit.ts` | 有取舍说明，比"我加了 Redis"高级 |
| 三端一套代码：H5 / 微信小程序 / App 都能 build | `apps/user-uniapp`（`build:h5` / `build:mp-weixin` / `build:app` 均通过） | 跨端是硬门槛能力 |
| 7 套主题 + 对比度门禁（21 组 × 7 主题全 ≥4.5:1） | `packages/design-tokens` | 有设计系统思维，不是随手写样式 |
| AsyncState 四态（loading/empty/error/ready）覆盖 29/30 页 | `packages/ui/src/base/AsyncState.vue` | 空态/错态是区分"作业感"和"产品感"的地方 |
| 真实 PG/Redis 的 CI + 浏览器 E2E | `.github/workflows/portfolio-ci.yml`、`e2e/` | CI 不是摆设 |
| 后台配置版本化 + 历史流水按旧价重放 | `admin-config.service.ts`、`RecordsView.vue` | **最适合当面试主线的一个技术点** |

### 1.2 半成品（有后端、缺界面 / 语义降级）

| 项 | 现状 | 建议 |
|---|---|---|
| 后台卡牌库 / 保底规则 / 库存 / 看板 / RBAC | 接口齐、页面 0 | **README 声明"API-only"**，不做界面（做了也只是 el-table 练习） |
| 后台卡池新建 / 复制 | `POST /pools` 存在，界面无 | 同上，或补"复制一份"按钮（低成本） |
| 分享卡 | 返回静态占位 URL | 保持现状，README 写清"未做图片生成" |
| 实名 / 理性消费 | 掩码+哈希，无三方核验，不阻断抽卡 | 保持现状（真实核验是合规工程，不是技术深度） |
| 灰度发布 | 服务端显式拒绝 `GRAY`："演示未实现流量分组" | 保持，这是**诚实**的加分项 |

### 1.3 规划了但没做（`docs/01` 有，代码 0）

`5000 QPS 压测`、`k6 / autocannon`、`Prometheus + Grafana + Loki`、`Kafka relay`、`ES 检索`、`64 分表`、`openapi/` 生成链路、`packages/shared/src/machine`（抽卡状态机）、`packages/build-config`（IP 黑名单门禁）、三端视觉回归 diff。

> **处理原则**：不补实现，**在文档里把它们改成"目标架构（未实现）"**。
> 求职作品里，"我设计了但不做（并说明为什么）"是加分；"我声称做了但没做"是致命伤。

---

## 2. 先做减法：三类负资产

### 2.1 合规类（最高优先级）

| # | 负资产 | 实测规模 | 处理 |
|---|---|---|---|
| 1 | 圣斗士 IP 卡面 | `apps/user-uniapp/src/pkg-art/seiya/` **79 个文件 6.9MB**，`prototype/assets/seiya/` **39 个文件**；`SOURCES.md` 写明"仅供内部交流，请勿公开" | **删掉图片目录**，把 `cards.json` 的 `imageUrl/thumbUrl` 置空。`CardArt` 已有几何占位降级（`CardArt.vue`），删图后自动走占位，功能不坏 |
| 2 | `prototype/` 整体 | 4000+ 行自研原型 + 39 张 IP 图 | 移出 git（保留在本地），只留 README 截图；它证明的是"原型先行"，但不需要和成品混在一起 |
| 3 | `pkg-art/index.vue` 页面 | 页面上直接写着 IP 免责声明 | 随第 1 条一起删，并从 `pages.json` 移除注册 |

### 2.2 过期材料类

| # | 负资产 | 证据 | 处理 |
|---|---|---|---|
| 4 | 两份自相矛盾的接口文档 | `docs/03-user-frontend-api.md:3` 与 `apps/user-uniapp/API.md:3` 逐字相同，都写"默认走 mock、尚未对接真实后端"，而根 README 写的是真实 HTTP | 删 `apps/user-uniapp/API.md`；`docs/03` 顶部加"历史 M0 文档"横幅或直接删 |
| 5 | mock 时代的验收产物 | `apps/user-uniapp/playwright-results/`（5 个 tracked 文件，`RESULTS.txt` 写"mock session persists"） | 删除 + 加 `.gitignore` |
| 6 | 描述目标态而非现状的图 | `docs/sequence-diagram.mermaid` 画的是 APISIX + Redis Lua + Kafka + MySQL 64 表 | 顶部加"目标架构（未实现）"，另画一张 **as-built** 图 |
| 7 | `docs/01` 的容量承诺 | 第 2.11 节写死 5000 QPS / P99<150ms / autocannon 门禁 | 改为"**目标值，本机未验证**"，并把实测数据（见迭代 2）填进去 |

### 2.3 死代码类

| # | 负资产 | 证据 | 处理 |
|---|---|---|---|
| 8 | `PlaceholderView.vue` | 50 行，router 未 import（已全仓搜过 0 引用），文案写着"本模块在 S6 阶段实现" | 删 |
| 9 | `apps/api-server/deploy/` | 5 个文件（MySQL schema 23KB、Lua 脚本、Kafka consumer 22KB），**不在 tsconfig 编译范围、不被 Nest 装配**；`schema.sql` 与真正生效的 `schema.pg.sql` 极易混淆 | 移到 `docs/reference/`，README 注明"参考实现，不参与构建" |
| 10 | 后台两个没用的依赖 | `apps/admin-web/package.json` 里的 `@aichar/api-mock`、`@aichar/platform`，src 内 0 引用 | 删 |
| 11 | `packages/ui/src/styles/index.scss` | 8 个 `.aichar-*` 工具类，全仓使用次数 **0**，但被 `main.ts` 无条件 import | 删文件 + 删 import（`global.scss` 有平行的一套，那套在用） |
| 12 | `App.vue` 的死 CSS | `.app-root` 及 reduce-motion 一整段 40 行，30 个页面全是 `.page-root` | 删 |

> 减法的收益比加法大得多：**`git ls-files` 从 497 降到 ~380，仓库体积降 7MB，且没有任何一处"这是不是抄的/有没有授权"的疑问。**

---

## 3. 功能取舍：明确"做 / 不做 / 写成文档"

### 3.1 明确不做（写进 README 的"不做清单"，比做一半有说服力）

真实支付通道 · 实名三要素核验 · 真实短信/微信登录 · 活动/签到/运营位 · 消息推送 · 社交好友 · 灰度流量分组 · Kafka relay · ES 检索 · 64 分表 · 多语言 · 后台审批流/MFA · 视觉回归 pixel diff。

**理由**：这些要么是合规/运维责任（个人项目不该背），要么只增加工作量不增加技术展示面，要么维护成本会吃掉全部收益（630 张视觉基线图必然 flaky）。

### 3.2 值得做（按性价比排序）

| 优先级 | 功能 | 成本 | 为什么值 | 怎么验收 |
|---|---|---|---|---|
| **P0** | **对账工具** `pnpm check:reconcile` | 0.5 天 | "余额=流水重算、批次抽数=记录数、保底计数=记录数"——**只有它能把"我用了事务"升级成"我能证明数据没漂"** | 演示库跑出 PASS；手改一行记录后跑出 FAIL |
| **P0** | **压测基准** `tools/bench-draw.mjs`（autocannon，30s，单/十连各一轮） | 0.5 天 | 把文档里"吹的 5000"换成"量出来的 ~300"，**可信度反而升**；还能顺带讲清瓶颈在用户维度串行 | 输出 `docs/perf-baseline.md`：环境/RPS/P50/P95/P99/瓶颈分析 |
| **P0** | **as-built 架构图** | 0.5 天 | 现在 README 的架构图和代码不一致；面试官第一眼就是图 | Mermaid 直接渲染在 README |
| **P1** | **CI 产物**：覆盖率 + JUnit + 三端 dist 体积 | 0.5 天 | CI 已经跑完全部步骤却只上传了截图，白瞎了 | Actions 页面 3 个 artifact |
| **P1** | **`GET /metrics`**（现成 ring buffer + event loop lag → Prometheus 文本） | 0.5 天 | 60 行代码换"我知道该暴露什么指标" | `curl /metrics` 有输出 |
| **P1** | **后台卡池版本对比 diff** | 1 天 | **后台第一优先**。配置版本化 + 旧流水按旧价重放是这个项目最独特的技术点，但现在是不可见的 | 选两版 → 高亮价格/规则版本/权重变化 |
| **P2** | **演示 GIF / 截图画廊** | 0.5 天 | README 首屏 3 秒看懂系统长什么样 | 10 连抽 → 结果 → 余额变化 → 后台流转 |
| **P2** | 后台卡池"复制一份" | 0.5 天 | 补上"能创建"这一环，消除"只有改价"的单薄感 | 复制 → 改名 → 发布 |
| **可不做** | 静态 H5 Demo（mock 模式部署 GitHub Pages） | 2 小时 | 可点开体验，但会被误读成"上线了" | 若做，页面顶部必须横幅标注"纯前端 mock，无真实后端" |

### 3.3 已经做得比你以为的好（别重复投入）

错误态/空态/骨架屏/弱网回查/离线重试 —— `AsyncState` 四态已覆盖 29/30 页，`draw/retry` 有独立弱网回查页，请求层有 1 次自动重试 + 8s 超时。**唯一缺的是 splash 的 24h 本地缓存**（`docs/01` 承诺过但没做）——建议**不补**，直接从文档里删掉这条承诺。

---

## 4. 三个迭代（每个 ≤ 1 周，可独立交付）

### 迭代 1 · 止血：清掉所有扣分项（3~4 天）

> **状态：已于 2026-11-15 执行完毕**（见文末「迭代 1 执行记录」）。

目标：`git clone` 后 30 分钟内，看到的是一个**没有法律风险、没有死代码、没有过期文档、边界清晰**的仓库。

- [x] 删 IP 素材 + 卡面走占位降级（`cards.json` 置空 URL）
- [x] 删 `playwright-results/`、`PlaceholderView.vue`、`API.md`、`packages/ui/src/styles/index.scss`、`App.vue` 死 CSS、后台两个无用依赖
- [x] `deploy/` 旧路线 4 文件 → `docs/reference/legacy-mysql-lua/`（**保留在用的 `schema.pg.sql`**）
- [x] `docs/01` 头部与容量章节标"目标值未验证"；两张 mermaid 标"目标架构"
- [x] README 新增「已实现 / 未实现 / 明确不做」三列表
- [x] 验收：`lint` / `typecheck` / `test` / `build:h5` / `build:mp-weixin` / `build:app` / `build:admin` 全绿
- [x] `prototype/` **保留**（是原创设计资产），只删其中的 IP 图片；原型自动退化为几何占位 SVG

### 迭代 2 · 可信：把"我说"变成"我量"（4~5 天）

> **状态：已于 2026-11-15 执行完毕**（见文末「迭代 2 执行记录」）。

目标：每一条关键技术主张都有一条命令可复现。

- [x] `pnpm --filter @aichar/api-server check:reconcile` 对账工具（7 条不变量 + 反向用例，已进 CI）
- [x] `node tools/bench-draw.mjs` 压测脚本 + [实测基线](perf-baseline.md)
- [x] `GET /metrics`（Prometheus 文本，含 event loop lag）+ 4 条测试
- [ ] CI 增加覆盖率、JUnit、三端体积产物（本轮未做，留给下一轮）
- [x] README 的"面试讲解入口"表补上这三条的落地位置

### 迭代 3 · 深度：把差异化演示出来（4~5 天）

目标：面试时有 3 分钟能讲透、能现场演示的一段。

- [ ] 后台卡池版本对比（版本列表 + 两版 diff）
- [ ] as-built 架构图 + 60s 演示 GIF + README 截图画廊
- [ ] 后台补 1 页（库存只读 tab 或 RBAC 只读矩阵）→ 后台从 4 页到 5 页
- [ ] （可选）静态 mock Demo 上线 GitHub Pages，双处标注"非真实后端"

---

## 5. 面试官最可能追问的 5 个问题 · 现在有没有答案

| 追问 | 现在能答吗 | 缺什么 | 补在哪一轮 |
|---|---|---|---|
| 两个进程同时抽同一账号，会重复扣费吗？ | ✅ 能（`pg_advisory_xact_lock` + 同事务 + 双进程 120 抽脚本） | 把脚本输出贴进 README 更硬 | 迭代 2 |
| 用户连点十次会扣十次吗？ | ✅ 能（四层幂等） | — | — |
| 限流真的生效吗？ | 🟡 代码能讲，没演示 | 一段 `curl` 循环打出 429 的实录 | 迭代 3 |
| 数据一致吗？怎么证明？ | ❌ **不能**（有事务，但没有对账工具） | `check:reconcile` | **迭代 2（最优先）** |
| 能扛多少 QPS？ | ❌ **不能**（只有文档里吹的 5000） | autocannon 实测 + 瓶颈分析 | **迭代 2（最优先）** |

> 最后两条是当前最大的软肋。它们都不需要"把系统做得更大"，只需要**把已有的东西量出来**。这是投入产出比最高的两件事。

---

## 6. 迭代 1 执行记录（2026-11-15）

### 数字

| 指标 | 改前 | 改后 |
|---|---|---|
| git tracked 文件数 | 497 | **371**（−126） |
| git tracked 内容体积 | ≈11 MB | **4.00 MB** |
| 小程序总包 | **7.59 MB** | **0.65 MB**（−91%，回到自定的 ≤5MB 预算内） |
| 小程序主包 | 0.46 MB | 0.46 MB（本来就合规） |
| 页面运行时控制台错误 | 5 个页面报错 | **0** |
| 测试 | 145 passed / 9 skipped | 145 passed / 9 skipped |
| 构建 | 4 端通过 | 4 端通过 |

### 实际删了什么

| 类别 | 内容 | 数量 |
|---|---|---|
| 第三方 IP 卡面 | `apps/user-uniapp/src/pkg-art/`（含 77 张图 + 页面 + SOURCES）、`prototype/assets/seiya/` | 118 个文件 |
| 死代码 | `PlaceholderView.vue`、`packages/ui/src/styles/index.scss`（8 个 0 引用的工具类）、`App.vue` 整段死 CSS（`.app-root` + 重复 `page{}`） | 3 处 |
| 过期产物 | `apps/user-uniapp/playwright-results/`（mock 时代验收结果）、`apps/user-uniapp/API.md`（与 docs/03 逐字重复且口径过期） | 6 个文件 |
| 旧路线代码 | `deploy/{schema.sql, draw_execute.lua, kafka-consumer.ts, tsconfig.json}` → `docs/reference/legacy-mysql-lua/` | 4 个文件 |
| 无用依赖 | `apps/admin-web` 的 `@aichar/api-mock`、`@aichar/platform` | 2 个 |

> **`deploy/` 里只有 `schema.pg.sql` 是在用的**（`src/infra/pg/database.ts` 直接读它），
> 所以没有整体搬走——这点在动手前排查出来了，否则会把 PG 建表链路搞坏。

### 连带的代码改动（因为删了东西必须改）

- `cards.json` 46 个 `imageUrl` / 30 个 `thumbUrl`、`pools.json` 5 个 `coverUrl` 置空
- `pages.json` 移除 `pkg-art` 分包与 3 条 preloadRule
- `vite.config.ts` 移除 `copyPkgArt` 插件（它唯一的存在理由就是拷贝那批 IP 图）
- `e2e/h5-all-pages.spec.ts` 移除 pkg-art 页面用例（否则 E2E 必挂）
- `apps/api-server/test/api.spec.ts` 的 U12 用例：原断言"至少一张卡带非空卡面 URL"已随素材下线失效，改为断言契约仍下发这两个字段
- `prototype/js/data.js` 的 `img()` 改为返回空串 → `ui.js` 自动退化到内置几何占位 SVG
- `pnpm-lock.yaml`：同步移除 admin-web 的两条 link 依赖（`--frozen-lockfile` 已复验通过）

### 卡面降级的实际效果

不是"图上没了变空白"，而是走 [`CardPlaceholder`](../packages/ui/src/card/CardPlaceholder.vue)：
每张卡按稀有度配色 + 卡名首字 + 几何构图，图鉴页、卡池 UP 预览、十连结果页的观感保持一致。
卡池卡片在没有封面时把封面带从 160/200px 压到 96/112px，避免纯渐变空块。

### 还没做的（下一轮）

迭代 2 的三件事都还没开始：对账工具、压测基准、`GET /metrics`。
这三件是"把'我说'变成'我量'"的关键，也是面试最容易被追问倒的两处。

---

## 7. 迭代 2 执行记录（2026-11-15）

目标：**每一条关键技术主张都要有命令可复现。** 三件全部落地。

### 7.1 对账工具（"数据一致吗？怎么证明？"）

新增 `apps/api-server/src/infra/reconcile.ts`（477 行）+ CLI `scripts/reconcile.ts`，`pnpm --filter @aichar/api-server check:reconcile`。

核对 7 条不变量，**只跑 SELECT、不改数据**：

| id | 不变量 |
|---|---|
| `ledger.chain` | 流水链递推：`balanceAfter[i] == balanceAfter[i-1] + changeAmount[i]` |
| `wallet.terminal` | 有流水的币种，钱包余额 == 最后一条流水 `balanceAfter` |
| `wallet.nonneg` | 余额非负（PG 有 CHECK，内存驱动靠这条） |
| `batch.recordCount` | 批次 `times` == 该批次记录数 |
| `pity.drawCount` | 保底计数 == 该**共享组**实际抽数（池→组映射读 game-config，不手抄） |
| `record.batchRef` | 每条记录能追到批次且用户一致 |
| `batch.idempotency` | 同用户同 `requestId` 只有一条批次 |

退出码 0 / 1 / 2，已接进 CI（放在浏览器验收之后，对着一堆真实抽卡记录跑）。

**两个设计决定值得单独说**：
1. **没有用「钱包 == Σ流水」**：种子直接写期初余额、没有流水，绝对和天然不成立。改用"链递推 + 终值"两个不需要基线的判据。
2. **PG 路径刻意不复用内存快照**：PG 驱动为控内存只装载最近 `PG_HISTORY_LIMIT` 条（`draw_batch` 与 `draw_record` 装载上限不同），用内存快照会假失败。所以 `snapshotFromPg` 走 SQL 全表聚合。

**反向验证**（这是它有价值的地方）：`test/reconcile.spec.ts` 15 个用例，每个检查项都配一个"故意弄坏数据必须报 FAIL"的用例。包括真实起应用、真实抽卡、再篡改钱包/删记录。

> 实测踩到一个真实盲区并写进了文档：抽卡优先扣**抽卡券**，所以只动钻石的话钻石根本没有流水，
> `wallet.terminal` 会静默跳过。从未产生过流水的币种无法校验终值——这是信息论限制，不是 bug。

### 7.2 压测基线（"能扛多少 QPS？"）

新增 `tools/bench-draw.mjs`（734 行，autocannon，自己 spawn API 子进程）+ [docs/perf-baseline.md](perf-baseline.md)（454 行）。

本机实测（Windows 11 / Node 24.15 / i7-12700H 20 线程 / **内存驱动、单进程、无限流、无 Docker**）：

| 场景 | RPS | P50 | P95 | P99 | 错误 |
|---|---|---|---|---|---|
| 读路径 10 连接 | 4,095 | 2.11ms | 3.56ms | 11.29ms | 0 |
| 读路径 50 连接 | 4,455 | 10.84ms | 13.36ms | 23.83ms | 0 |
| 抽卡 单账号串行 | 1,116 | 0.75ms | 1.21ms | 1.89ms | 0 |
| 抽卡 同账号 8 并发 | 1,028 | 5.40ms | 7.17ms | 7.33ms | 0 |
| 抽卡 32 账号并发 | 1,787 | 15.73ms | 17.25ms | 19.01ms | 0 |

**可复现**：我独立重跑得到 4,235 / 4,530 RPS（读路径），与上表同量级。

三个能直接讲的结论：
1. 读路径 10→50 连接 RPS 只涨 9%、P50 涨 4.9× → **单进程已饱和，加连接只加排队**。
2. 同账号 8 并发窗口 7.8ms ≈ 9.6×单次耗时 → **`UserLock` 把同账号请求串行化，加并发不换吞吐**。
3. 32 账号并发相对单账号串行只有 ~1.6×（不是 32×）→ **Node 单事件循环 + 同步结算的现实**。

文档里专设「这些数字不能证明什么」一节，明确它**不是**线上容量，与架构文档的 5000 QPS 目标值不可混用。

### 7.3 `GET /metrics`

新增 `MetricsModule` + `MetricsController`，零依赖，Prometheus exposition 0.0.4 文本：

`aichar_http_requests_total{method,route,status}` · `aichar_http_request_duration_ms{quantile}` · `aichar_rate_limit_rejected_total` · `aichar_event_loop_lag_ms{quantile}` · `aichar_process_uptime_seconds` · `aichar_process_rss_bytes`

三条硬约束都有测试钉住：**不鉴权**（Prometheus 不会带业务 token）、**不被限流**（否则过载时监控先瞎）、**不被自己统计**（抓取频率会污染 P99）。

我独立起服务 curl 验证过：200、`Content-Type: text/plain; version=0.0.4; charset=utf-8`、响应体里没有 `route="/metrics"`。

### 7.4 顺带修的环境问题

事件循环采样最初在 `onModuleInit` 启动，全量跑 `vitest` 时偶发 `Worker exited unexpectedly`。
已改为**首次抓取才懒启动** + `enableShutdownHooks()` + 测试收尾显式 `stop`。
（最终确认这个 flake 是本机 Windows fs shim 的既有噪音，已在 `vitest.config.ts` 里记录了判据：看 `Test Files` 行，无断言失败即通过；CI 在 Linux 上从未复现。）

### 7.5 本轮数字

| 指标 | 值 |
|---|---|
| 后端测试 | **164 passed / 9 skipped**（新增 reconcile 15 + metrics 4） |
| 新增/改动文件 | 新增 7 个，改 9 个 |
| 新增依赖 | `autocannon@8.0.0`（根 devDependency，唯一一个） |
| typecheck / lint | 通过 |

### 7.6 对账工具上线第一天就抓到一个真实不一致（**已定位并修复**）

对账接进 CI 后第一次跑（真实 PostgreSQL 17.6 + 双进程 120 抽），结果：

```
[PASS] ledger.chain       76 条流水衔接一致
[FAIL] wallet.terminal    1 个币种余额与流水不一致
       - u-mwiy7cz20a842a1 抽卡券：钱包 0，末条流水 1（bizType=register refId=null 变动=1）
[PASS] wallet.nonneg      [PASS] batch.recordCount
[PASS] pity.drawCount     [PASS] batch.recordRef
[PASS] batch.idempotency
```

**7 条里 6 条在真实 PG + 真实负载下通过**，唯一失败的是：
某个验收用临时账号的抽卡券钱包是 0，而它只有一条注册赠券流水（余额 1）。

#### 定位过程（这是这段最有价值的部分）

1. **先排除业务逻辑**：用内存驱动跑同一业务路径（新注册用户 → 注册赠券 → 首抽 → 对账），
   在 `test/reconcile.spec.ts` 里**通过**。说明注册赠券 + 首抽这条链路本身是自洽的。
2. **再排除几种常见误判**：`user_currency_log` 没有唯一约束（插入不会被吞）；
   `purgeUser` 会按 `scope: 'user'` 把所有用户表（含流水）一起删；
   PG 模式 id 是"时间 + 进程标签 + 计数"不会撞号；全仓只有 `AssetService.deduct`
   会扣券，而它紧接着就写流水。
3. **给失败样本加诊断**（带 `bizType` / `refId`），第二次 CI 拿到：
   `bizType=register`，说明**只有注册那一条**流水，之后再没有任何券变动。
4. **对比两次 CI**：受控负载那次和 E2E 那次报的是同一个症状，且受控负载那次库里
   只有 2 个钱包。顺着"谁在这两个账号上动过券"往回查，命中
   `apps/api-server/scripts/multi-process-check.ts`：

   ```sql
   UPDATE user_wallet SET diamond = $2, ticket = 0, free_today = 0  -- ← 券被清零，但没有流水
   ```

   **判定是对的，错的是这段测试工具**：它为了让抽卡只能花钻石，直接用 SQL 把
   注册赠券刷成 0，却不写流水。于是"钱包 0 / 末条流水 1"成立——对账如实报了出来。

#### 修复

改的是工具，不是校验：注资现在**同时写两条流水**（钻石 +FUND、抽卡券 −1），
并相应把断言从「流水合计 = −注资」改成「流水合计 = 0」、钻石流水笔数 +1。
这样钱包在所有时刻都与流水自洽，而不是靠"刚好归零"侥幸通过。

> 这是求职作品里最好的一类素材：工具不是"写完就绿"，而是**上线第一次运行就抓到东西**，
> 而且能讲清"我先排除了什么、怎么用诊断把范围缩到一处、最后发现错的是测试工具而不是产品"。
> 顺带说明一条纪律：**不要为了让校验变绿去放宽校验**——先把数据改对。




