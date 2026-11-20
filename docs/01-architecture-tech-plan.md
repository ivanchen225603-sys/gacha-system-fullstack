# 抽卡系统 技术方案（架构设计 · 评审稿 v1.4）

> **⚠️ 阅读前必读：本文档是「目标架构」设计稿，不是代码现状。**
>
> - **性质**：这是 **2026-11-13 的设计方案（目标态）**，用于记录当时的架构讨论与取舍过程（v1.4 评审稿），**不代表当前仓库的实现形态**。
> - **规划 ≠ 实现**。当前代码的实际形态与可复现的验收数据，见根 [`README.md`](../README.md) 与 [`docs/04-portfolio-roadmap.md`](./04-portfolio-roadmap.md)。
> - **特别声明**：本文中的 **5000 QPS 容量 / P99 < 150ms / Kafka 异步落库 / Elasticsearch 检索 / MySQL 64 分表 / Prometheus + Grafana 监控 / autocannon + k6 压测门禁** 均**未实现**，属目标值。
> - **实际落地形态**：NestJS 单服务（12 个模块）+ PostgreSQL 单库 + 单事务 + `pg_advisory_xact_lock` 用户维度串行 + outbox 表（**只有表，没有投递进程**）。
> - **文中引用的以下路径/素材在当前仓库已不存在**：`openapi/` 生成链路、`packages/shared/src/machine/`、`packages/build-config/`、`prototype/assets/seiya` 卡面素材。第三方 IP 卡面已整体移除，改用 `packages/ui/src/card/CardPlaceholder.vue` 的几何占位；文中提到的 `deploy/` MySQL/Kafka 参考实现已移到 [`docs/reference/legacy-mysql-lua/`](./reference/legacy-mysql-lua/)。

| 项目 | 内容 |
|---|---|
| 项目名称 | AICar 抽卡系统（多端：Web / 微信小程序 / App） |
| 文档版本 | v1.4（评审稿 · 技术栈定稿 Node.js · 已与三端原型对齐 · D1~D13 全部确认） |
| 文档类型 | 技术方案 / 架构设计（不含编码，不含 PRD） |
| 目标读者 | 客户评审方、产品经理、后端/前端/测试工程师 |
| 编写角色 | 架构师 |
| 结论摘要 | 采用 **pnpm Monorepo + uni-app 一套代码（H5/小程序/App）+ 独立 Vite+Vue3 运营后台 + NestJS 11（Node.js 24 LTS）服务端 + Redis Lua 原子抽卡 + Kafka 异步落库 + MySQL 应用层薄路由分库分表** 的方案，可在 5000 QPS 抽卡峰值下保持 P99 < 150ms 与强一致扣费。 |

---

## 原型对齐说明（v1.3 必读）

**`prototype/` 是 UI 与交互的事实来源（Source of Truth）。** 用户已交付一套可运行的三端原型（`D:/chy/AICar/prototype/`，单文件 HTML，3131 行，覆盖 H5 桌面 / H5 移动 / 微信小程序 / App 四种形态的视觉与交互）。本架构文档在 v1.3 中与原型做了全量对齐，规则如下：

| 冲突类型 | 判定 |
|---|---|
| **页面数量与页面职责** | **以原型为准**。`prototype/js/data.js` 的 `PAGES` 数组（29 条）是页面清单的唯一真源；本文件 6.1 的表格只是把它翻译成工程语言（路由/分包/状态/接口），不新增也不删减页面 |
| **文案、卡片数据、卡池数值、商店/任务/公告内容** | **以原型为准**。原型里的 38 张卡、5 个卡池、6 个任务、5 个商店项、4 条公告、7 条 FAQ 就是首版内容基线 |
| **视觉风格（配色、稀有度视觉、主题）** | **以原型为准**。原型 `css/themes.css` 定义了 7 套主题、每套约 44 个 CSS 变量，本文件 1.6 将其工程化为"多主题设计令牌" |
| **概率数值（0.6% / 5.1% / 90 抽 / 74 抽软保底 / 十连必出 SR+ / UP 50%）** | **以原型为准，但必须经离线仿真验证后才允许对外公示**，见 **Q2**（4.5） |
| **跨池保底继承口径** | **以原型为准**（限定池之间共享、常驻池独立、新手池独立且总次数 50 封顶），见 4.3 |
| **抽卡内部实现顺序** | **不以原型为准**，见 **Q1**（2.5 / 4.1）——原型是前端演示实现，服务端必须按其语义重写，禁止照搬 |
| **新手池文案与实现一致性** | **原型自相矛盾**（文案承诺了代码没实现的规则），见 **Q3**（第 10 章 D11）。**已裁定：选 A（删文案）**，文案改为「每 10 抽必出 4 星及以上」，不补实现 |

**三处必须显式标注的例外（本文件不与原型对齐的地方）：**

| 编号 | 原型现状 | 本文件的处理 | 位置 |
|---|---|---|---|
| **Q1** | `js/gacha.js:81-90` 先抽完 10 次、再把某一抽的 3 星**事后改写**成 4 星并清零 `since4` | **服务端禁止"抽完再改序列"**。十连必出 SR+ 必须在**第 10 抽的稀有度判定阶段**作为约束进入 Lua | 2.5 / 4.1 |
| **Q2** | 公示页直接展示 `RULE.rates` 的"综合概率 1.600% / 13.000%" | 该数值**未经仿真验证，不可直接背书**。升级为发布硬门禁（偏差 >0.05 个百分点阻断发布） | 4.5 |
| **Q3** | 新手池文案写"前 10 次十连必出 SR 及以上"，但代码未实现 | **原型自相矛盾**。已裁定 **D11 选 A（删文案、不补实现）**：文案改为「每 10 抽必出 4 星及以上」（= 已实现的 `ten_pull_rule_json`），代码侧不引入额外保底 | 第 10 章 D11 |

> **对齐范围声明**：v1.3 只做"增量对齐"，**不改动 v1.2 已确认的架构骨架**（服务端 Node.js + NestJS、Redis Lua 原子、Kafka 异步落库、应用层薄路由分片、zod 单一真源）。新增内容集中在 1.6（主题令牌）、2.5/2.6（十连约束）、3.2/3.3（数据模型）、第 4 章（保底三条规则 + 4.6/4.7）、第 5 章（回查与资源域接口）、第 6 章（29 页清单与分包重算）、第 10 章（D11）。

---

## 0. 结论速览（供评审快速判断）

### 0.1 五个核心结论

| # | 结论 | 一句话理由 |
|---|---|---|
| 1 | **用户端只写一套代码**：uni-app(Vue3) 编译 H5 + 微信小程序 + App；**运营后台单独一个 Vite + Vue3 + Element Plus 应用** | 用户端三端 UI/交互语义必须一致（核心诉求），一套代码是唯一能低成本守住一致性的形态；后台是 PC 重表格/重表单场景，塞进 uni-app 会付出巨大且无收益的适配成本 |
| 2 | **抽卡逻辑"服务端权威 + 客户端只做表现"**，抽卡状态机放在 `packages/shared`，服务端与客户端共用同一份状态机定义 | 概率、保底、扣费一旦客户端参与即不可审计；但三端动画/流程一致性又要求客户端有同一套流程认知，故状态机"逻辑共享、执行权在服务端" |
| 3 | **单次抽卡 = 1 次 Redis Lua 原子操作完成"幂等校验 + 货币扣减 + 保底推进 + 限量库存扣减"，DB 落库全部异步** | 抽卡是"读配置 + 写热点"，同步链路里绝不能出现 MySQL 事务；把强一致范围压缩到一个 Redis 单 key 的原子脚本内 |
| 4 | **抽卡流水按 `user_id` HASH 分 64 表；运营侧时间范围查询走 ES/ClickHouse 旁路** | 用户端 95% 查询是"我的历史"（按用户），运营是"某时段全量"（按时间），两种访问模式互斥，必须拆到不同存储，不能靠一套索引兼得 |
| 5 | **结果可复现**：每次抽卡落库 `algorithm_version + seed + pity_snapshot + pool_version`，任何人可用同输入离线重放出同一结果 | 客诉复盘、概率合规审计、灰度对账的唯一可靠手段；没有它，概率类系统无法自证清白 |

### 0.2 推荐技术栈（一句话）

> **Vue3 + TypeScript + uni-app（用户三端）+ Vite + Element Plus（后台）｜ Node.js 24 LTS + NestJS 11 + TypeScript 5.x（服务端）｜ Redis 7 Cluster + Lua ｜ MySQL 8.0 + 应用层薄路由分片（64 表）｜ Kafka ｜ APISIX 网关 ｜ Docker + K8s ｜ Prometheus + Grafana + Loki + OpenTelemetry**

### 0.3 高并发方案五要点（详见第 2 章）

1. **同步链路只碰 Redis，不碰 MySQL**：`网关 → 无状态应用 → Redis Lua（原子）→ 返回`，MySQL 由 MQ 消费端批量写。
2. **同用户并发串行化**：以 `{u:userId}` 为 Redis Cluster hash tag，同一用户的所有抽卡落到同一 slot，由 Lua 脚本天然串行；跨实例一致，无需分布式锁。
3. **幂等键前置占位**：`idem:{userId}:{requestId}` SETNX 抢占，失败即返回首次结果（结果缓存 10min），彻底杜绝重复扣费/重复发卡。
4. **限量卡库存分段**：单卡库存拆 64 段（`stock:{pool}:{card}:{seg}`），Lua 轮询选段 DECR，避免单 key 热点；扣减失败自动降级为"替代卡"并回补，杜绝超卖。
5. **配置多级缓存 + 版本号**：`lru-cache`（进程内 L1，命中率 >99%）+ Redis（L2）+ **自建 single-flight 防击穿** + DB 三级；配置带 `pool_version`，灰度按 userId hash 分批生效，旧版本缓存保留至 TTL 自然过期，**发布期间抽卡零中断**。

### 0.4 决策记录（13 项已确认，待裁定 0 项）

见 [第 10 章 · 决策记录](#10-决策记录已确认)。**13 项决策已于 2026-11-13 全部确认**：D1 服务端语言 = Node.js 24 LTS + NestJS 11（用户指定）；D2~D10 按架构师默认值执行；D11 新手池文案（选 A）；D12 卡面资源策略（占位卡面 + 不绑 IP）；D13 首期范围（全量前端壳子 + mock 数据层）。四个曾为强阻塞项的决策（D1 语言、D2 量级、D3 合规、D4 支付）均已定案，**可进入 M0**。

---

## 1. A. 多端代码组织（三端一致性）

### 1.1 结论：Monorepo + "一套用户端 + 一套后台"

**推荐形态：**

```
apps/user-uniapp   ── uni-app(Vue3+TS) 一套代码 ──┬─→ H5（PC 浏览器 + 移动浏览器）
                                                   ├─→ 微信小程序（mp-weixin）
                                                   └─→ App（Android / iOS，原生壳或原生渲染）
apps/admin-web     ── Vite + Vue3 + Element Plus  ──→ PC 浏览器（运营后台）
apps/server        ── NestJS 11（Node.js 24 LTS）多模块应用
packages/shared    ── 类型 / API SDK / 领域逻辑 / 状态机 / 校验 / 设计 token
```

**三种候选方案对比（为什么淘汰另两个）：**

| 方案 | 一致性 | 开发成本 | 端能力覆盖 | 性能/体验 | 结论 |
|---|---|---|---|---|---|
| **① 一套 uni-app + 独立后台**（推荐） | ★★★★★<br>同一份组件/样式/状态机 | ★★★★<br>约 1.0 倍基准工作量 | ★★★★<br>小程序能力受限处用条件编译补齐 | ★★★<br>小程序 canvas/动画有限制，需降级策略 | **采用** |
| ② 三套独立应用（Vue3 H5 / 原生小程序 / App） | ★★<br>靠规范+Code Review 硬守，长期必然漂移 | ★<br>约 2.2~2.6 倍工作量 | ★★★★★ | ★★★★★ | 淘汰：一致性是核心诉求却成本最高 |
| ③ H5 套壳（WebView 装 App / 小程序 webview） | ★★★★ | ★★★★★ 最低 | ★<br>小程序 webview 域名备案+虚拟支付限制；App 套壳动画卡顿、支付体验差 | ★★ | 淘汰：抽卡动效与支付是核心体验，WebView 撑不住 |

> **关键论证（针对"三端一致性"这一核心诉求）**：
> 抽卡系统的体验一致性 = ①同样的卡池数据 ②同样的概率/保底表现 ③同样的抽卡动画节奏 ④同样的结果呈现 ⑤同样的错误提示。
> ① 由服务端单一数据源保证；② 由 `packages/shared` 状态机保证；③④⑤ 若三套代码分别实现，任何一次运营侧文案或稀有度表现调整都要改 3 处、测 3 遍——这不是"人力问题"，而是**必然的语义漂移**。因此唯一符合诉求的形态是"一套代码 + 平台能力抽象 + 差异收敛清单"。
> 后台不并入的理由：运营后台是 PC-only、强表格/强表单/强权限场景，用 uni-app 写表格与批量编辑是负收益；且后台与用户端**不需要**体验一致，需要的是信息密度与操作效率。二者共享的只有 `shared` 里的类型与 SDK。

### 1.2 工具链与工程规范

| 项 | 选择 | 说明 |
|---|---|---|
| 包管理 | **pnpm 9** workspace | 硬链接省磁盘，monorepo 事实标准 |
| Node | 20 LTS（`.nvmrc` 锁定） | uni-app/vite 生态兼容性最稳 |
| 语言 | TypeScript 5.x，全仓 `strict: true` | 契约优先的前提 |
| 构建 | 用户端 uni-app 自带 vite 构建；后台 Vite 5 | 统一 `vite.config` 复用策略放 `packages/build-config` |
| 规范 | ESLint 9 + Prettier + Stylelint + husky + lint-staged | 提交前强制 |
| 提交 | Conventional Commits + changesets（版本发布） | shared 变更需 changeset，避免三端版本错配 |
| 测试 | Vitest（shared 单测）+ Playwright（H5/后台 E2E）+ 小程序自动化（miniprogram-automator） | 见 1.6 |

### 1.3 目录结构（Monorepo 全量）

```
AICar/
├─ pnpm-workspace.yaml
├─ package.json                 # 根脚本：dev:user / dev:admin / dev:server / build:*
├─ tsconfig.base.json
├─ .nvmrc  .editorconfig  .eslintrc.cjs  .prettierrc
├─ docs/                        # 本方案、PRD、接口文档
│   ├─ 01-architecture-tech-plan.md
│   ├─ sequence-diagram.mermaid
│   └─ class-diagram.mermaid
├─ packages/
│   ├─ shared/                  # ★ 三端一致性内核
│   │   ├─ src/types/           # 由 OpenAPI 生成的 DTO + 手写领域类型
│   │   ├─ src/api/             # 请求封装（适配层注入 HTTP 实现）+ 各模块 SDK
│   │   ├─ src/domain/          # 领域逻辑：稀有度、十连展示排序、重复卡转化计算
│   │   ├─ src/machine/         # ★ 抽卡流程状态机（drawFlowMachine）
│   │   ├─ src/validate/        # zod schema，前后端共用校验
│   │   ├─ src/format/          # 时间/货币/概率格式化
│   │   └─ src/constants/       # 错误码、枚举（与后端 code 一一对应）
│   ├─ design-tokens/           # ★ 设计令牌源：1 份 base + 7 套主题（见 1.6.1）
│   │   ├─ tokens.base.json     # 与主题无关：尺寸/字阶/间距/圆角/动效时长/层级/断点
│   │   ├─ themes/*.json        # 7 套主题各约 50 个颜色变量（goldcloth/star/sakura/cyber/ink/fresh/ocean）
│   │   ├─ schema/theme.schema.json  # 变量名白名单 + 必填校验（缺项构建失败）
│   │   └─ build.ts             # → tokens.css(7 组 [data-theme]) + tokens.scss + uni 主题 JSON + card-styles.css + contrast-report.md
│   ├─ ui/                      # ★ 自研原子组件（三端共用，不依赖任何 UI 框架）
│   │   ├─ base/ (Button, Icon, Tag, Dialog, Toast, Loading, SafeArea…)
│   │   ├─ business/ (CardArt, CardPlaceholder, CardFace, RarityBadge, DrawButton, PityBar, CardGrid…)
│   │   └─ business/ 不直接 fetch —— 只吃 props，数据由页面注入
│   ├─ api-mock/                # ★ D13：mock 数据层（M0 壳子期的唯一数据源）
│   │   ├─ src/handlers/*.ts    # 按域分文件：pools / draw / records / cards / tasks / shop / announcements / compliance / auth
│   │   ├─ src/handlers/draw.ts # ★ 复用 shared/domain 的真实保底逻辑（不是随机糊弄，见 6.3）
│   │   ├─ src/fixtures/*.json  # 静态数据：38 张卡 / 5 个卡池 / 6 个任务 / 5 个商品 / 4 条公告 / 7 条 FAQ / 规则表
│   │   └─ src/server.ts        # 拦截器：按 5.2 的 32+3 条接口路由到 handler，返回 z.infer 结构
│   ├─ platform/                # ★ 平台能力抽象层（接口 + 各端实现）
│   │   ├─ src/index.ts         # createPlatform() 统一入口
│   │   ├─ src/adapters/storage.ts   request.ts   router.ts
│   │   ├─ src/adapters/dialog.ts    animation.ts  share.ts  login.ts  pay.ts  theme.ts
│   │   └─ src/adapters/index.h5.ts / index.mp-weixin.ts / index.app.ts
│   └─ build-config/            # 共享 vite/eslint/tsconfig 片段 + ip-denylist.json（D12 发布门禁）
├─ apps/
│   ├─ user-uniapp/
│   │   ├─ src/pages/           # ★ 29 页（splash/login/pool/draw/history/collection/resource/compliance/mine，见 6.1）
│   │   ├─ src/components/      # 页面级组合组件（用 @aichar/ui 原子组件拼装）
│   │   ├─ src/stores/          # Pinia：app/user/pool/draw/history/collection/item/task/shop/ledger/coupon/news/settings/compliance
│   │   ├─ src/styles/          # 全局样式 + 响应式断点 + 安全区
│   │   ├─ src/static/          # 图片/音频（按分包规划）
│   │   ├─ src/pages.json       # 路由 + 分包配置
│   │   ├─ src/manifest.json    # 三端 appid/权限/分包/优化项
│   │   └─ vite.config.ts
│   └─ admin-web/
│       ├─ src/views/           # 卡池/卡牌/概率保底/排期/流水/看板/权限
│       ├─ src/components/      # 表格、表单、JSON 规则编辑器、发布确认
│       ├─ src/router/  src/stores/  src/api/
│       └─ vite.config.ts
├─ apps/server/                 # NestJS 11 (Node.js 24 LTS) workspace（详见第 7 章）
│   ├─ apps/api/                # 对外 REST（用户端）
│   ├─ apps/draw/               # ★ 抽卡核心（无状态，可水平扩）
│   ├─ apps/admin/              # 后台 REST
│   ├─ apps/jobs/               # 定时任务（@nestjs/schedule + BullMQ repeatable：排期上下架、对账、归档、崩溃补偿）
│   ├─ apps/consumers/          # Kafka 消费者（落库、统计、埋点）
│   └─ libs/                    # 共享库：shard-router(薄路由) / redis / cache / kafka / idempotency / auth / common
├─ openapi/                     # ★ 契约源（由 zod schema 生成 openapi/*.yaml，见 5.6）
├─ deploy/                      # docker-compose / k8s / nginx / apisix
└─ scripts/                     # codegen、压测脚本(autocannon/k6)、数据初始化
```

### 1.4 三端差异如何收敛（分层策略）

**总原则：能抽象的不条件编译；必须分支的集中到 `packages/platform` 一个文件里，业务代码永不出现 `#ifdef`。**

| 层 | 策略 | 说明 |
|---|---|---|
| 数据/类型/校验 | 100% 共享 | `packages/shared`，零条件编译 |
| 领域逻辑（概率展示、排序、转化计算） | 100% 共享 | 纯函数，Vitest 覆盖 |
| 抽卡流程状态机 | 100% 共享 | 三端动画时序由同一状态机的 `state + elapsed` 驱动 |
| 网络请求 | 抽象为 `HttpClient` 接口 | H5/App 用 axios/fetch，小程序用 `uni.request`；统一拦截器：token、重试、错误码、loading |
| 存储 | `StorageAdapter` | H5→localStorage，小程序/App→`uni.setStorageSync`（含 10MB 上限保护） |
| 路由/导航 | `RouterAdapter` | H5→vue-router；小程序/App→`uni.navigateTo/switchTab`；返回栈语义统一封装 |
| 弹窗/Toast | `DialogAdapter` | 三端控件差异大（小程序不支持自定义 alert 样式），统一走自研 `ui/base/Dialog`，禁止用原生 |
| 动画 | `AnimationAdapter` | H5/App→CSS3 transform+opacity（GPU）；小程序→CSS 优先，复杂逐帧降级；**禁止依赖 Web Animations API / SVG SMIL** |
| 登录 | `LoginAdapter` | H5→手机号+验证码 / 微信网页授权；小程序→`uni.login` code 换 openid；App→手机号+第三方 SDK |
| 支付 | `PayAdapter` | 各端差异最大且合规风险最高，见 1.7 与第 10 章 |
| 分享 | `ShareAdapter` | 小程序用 `onShareAppMessage`；H5 用 Web Share API + 复制链接兜底；App 用原生分享 |
| 埋点 | `TrackerAdapter` | 三端统一事件名（定义在 shared/constants），通道各自实现 |
| 条件编译 | **仅允许出现在 `packages/platform/adapters/*` 与 `pages.json/manifest.json`** | 由 ESLint 自定义规则 `no-conditional-compile` 强制，业务代码出现 `#ifdef` 即报错 |

### 1.5 UI 组件选型：为什么"必须自研原子组件"

| 候选 | 优点 | 致命问题 | 结论 |
|---|---|---|---|
| uni-ui | 官方维护、开箱即用 | 视觉风格固定且偏移动端，PC 上呈现明显"手机 App 拉伸"感；主题定制能力弱 | 仅可用于**非核心**工具类（如 `uni-load-more`），核心视觉不用 |
| uview-plus / uview-pro | 组件全、国内生态好 | 体积大（影响小程序分包）、PC 端布局不自适应、版本迭代与 uni-app 版本强耦合 | 不采用 |
| Element Plus（后台） | PC 表格/表单最强 | 移动端不可用（不适合小程序） | **仅后台用** |
| **自研 `packages/ui` 原子组件** | 三端渲染一致（CSS 变量 + rpx/px 双单位）；PC 与移动同一套响应式规则；稀有度视觉可完全掌控；可按需引入，包体可控 | 初期需投入约 15~20 个基础组件 | **采用（核心）** |

**自研组件清单（第一版）**

| 类别 | 组件 | 关键能力 |
|---|---|---|
| base | Button / Icon / Tag / Dialog / Toast / Loading / SafeArea / Skeleton / Empty | 统一 hover（H5 能力探测）、focus-visible 键盘可达、点击态 |
| business | CardFace（卡面）/ RarityFrame（稀有度边框光效）/ CardGrid（5×2 与 3×4 自适应）/ PityBar（保底进度条）/ DrawButton（单抽/十连）/ ResultReveal（翻牌动画） | 稀有度色来自 design-tokens；动画时长来自 token（三端一致节奏） |

> 单位策略：设计稿按 750 宽；组件内部用 `rpx`（uni-app 自动换算），**PC 端由最外层容器锁定最大宽度并用 `px` 覆盖断点规则**（见 1.7）。这是 uni-app 写 PC 页面的关键技巧。

### 1.6 一致性保障机制（四道防线）

| 防线 | 机制 | 落地手段 | 验收 |
|---|---|---|---|
| ① 视觉一致 | **单一设计令牌源 → 多主题令牌集**（v1.3 更正：不再是"一套 tokens.json"，而是"1 份 base + 7 份主题"） | `packages/design-tokens/` 下 `tokens.base.json`（与主题无关的尺寸/字阶/动效/层级）+ `themes/{goldcloth,star,sakura,cyber,ink,fresh,ocean}.json`（各约 50 个颜色变量）；构建期产出 `tokens.css`（7 组 `[data-theme=x]` 规则）+ `tokens.scss` + uni-app 主题 JSON。组件与页面只允许引用变量，禁止硬编码色值/字号（Stylelint `declaration-property-value-allowed-list` 拦截 hex） | PR 检查 + **WCAG AA 门禁（见 1.6.3）** + 视觉回归基线（7 主题 × 3 端截图） |
| ② 行为一致 | **共享业务状态机** | `packages/shared/machine/drawFlowMachine.ts` 定义 `idle → validating → requesting → revealing → settling → done/error` 及允许的转移与超时；三端抽卡页都是"渲染状态机的一个投影" | Vitest 单测覆盖全部转移；三端 E2E 用同一组交互脚本 |
| ③ 契约一致 | **契约优先（zod 单一真源 → 前端类型 + 后端校验 + OpenAPI 文档）** | `packages/shared/src/schema/*.ts`（zod）为唯一事实源；后端用 `nestjs-zod` 的 `ZodValidationPipe` 做入参校验、用 `z.infer` 推导出参类型，构建期由 `@nestjs/swagger` 生成 `openapi/*.yaml`；用户三端与后台直接 `import` 同一份 schema（**运行时同源，不只是类型同源**）。CI 校验"生成文档与代码不一致即失败" | CI 门禁；`shared/constants/errorCode` 与后端异常枚举同源 |
| ④ 表现一致 | **三端 E2E + 视觉回归** | H5/后台：Playwright（桌面 1440 / 平板 768 / 手机 390 三档视口 + 关键页截图 diff）；小程序：miniprogram-automator 跑主流程断言（不做像素 diff）；App：真机冒烟（HBuilderX 云打包 + 手动 checklist） | 每个里程碑跑一次全量；差异 > 0.5% 阻断合并 |

> **状态机放 shared 的价值**：抽卡是"点了按钮 → 等待 → 逐张翻牌 → 结算"的时序体验。若三端各写一份时序，则"十连逐张翻牌的间隔、跳过按钮何时可点、失败后能否重试、重试是否复用同一 requestId"这些策略必然分叉。共享状态机把这些**策略**固化为代码，三端只负责"把状态画出来"。

#### 1.6.1 设计令牌：从"单套"改为"1 + 7 多主题"

原型已实现 **7 套主题**（`prototype/js/data.js` 的 `THEMES` + `prototype/css/themes.css` 的 7 组变量），通过根节点 `data-theme` 属性 + CSS 变量切换，用户可在「我的 → 主题选择」页即时切换并持久化。架构层必须把它工程化，而不是"上线后再说"。

| 主题 id | 名称 | 基底 | 主色 / 次色 / 强调（原型 swatches） |
|---|---|---|---|
| `goldcloth`（默认） | 金织 | 深色 | `#0a0804` / `#e8c15a` / `#9a6b20` |
| `star` | 星辉 | 深色 | `#07090f` / `#d4b072` / `#7b93ff` |
| `sakura` | 樱色 | 深色 | `#2a1820` / `#ffb6c8` / `#f0c27a` |
| `cyber` | 赛博 | 深色 | `#05060a` / `#00f0e0` / `#ff2bd6` |
| `ink` | 水墨 | 深色 | `#1a1814` / `#c44a3a` / `#c4a86a` |
| **`fresh`** | 清透 | **浅色** | `#f3f6f8` / `#1a9a96` / `#2a7ae0` |
| `ocean` | 深海 | 深色 | `#07141e` / `#3ec8d8` / `#f0c060` |

**令牌文件结构（唯一真源，禁止在主题文件里写死业务语义）**

```
packages/design-tokens/
├── tokens.base.json          # 与主题无关：尺寸/间距/字阶/圆角/动效时长/层级/断点（单份）
├── themes/
│   ├── goldcloth.json        # 约 50 个颜色变量（对应原型 --bg-0..3/--text-1..3/--accent*/--rarity-*/--grad-*/--shadow/--glow/--focus 等）
│   ├── star.json  sakura.json  cyber.json  ink.json  fresh.json  ocean.json
├── schema/theme.schema.json  # zod/JSON Schema：变量名白名单 + 颜色格式 + 必填项（少一个变量即构建失败）
└── build.ts                  # 产出 →
    ├── dist/tokens.css       # :root 兜底 + 7 组 [data-theme="x"] { … } 规则组
    ├── dist/tokens.scss
    └── dist/uni-theme.json   # uni-app 用：{ themeId: { varName: value } }，供运行时注入
```

**三条硬约束**

1. **变量名是契约**：`theme.schema.json` 固定变量名集合（约 50 个）。新增主题必须填满全部变量，缺项构建直接失败——避免"某主题某处文字看不见"。
2. **`tokens.base.json` 里不允许出现颜色**：颜色只能来自主题文件。这样"新增第 8 套主题"= 新增 1 个 JSON，不碰任何组件。
3. **业务组件禁止自造颜色**：稀有度色只能取 `--rarity-3/4/5` 及其 `-bg`，渐变只能取 `--grad-btn/-2/--grad-hero/--grad-banner`；Stylelint 拦截 hex/rgb 字面量。

**卡面资源策略（D12 强制执行，v1.4 新增）**

> **问题**：卡面是 29 个页面里出现频次最高的视觉单元（图鉴、池详情、抽卡、结果、记录、批次、转化、分享都要用）。如果页面直接写 `<image :src="card.image">`，那么"美术到位"那一天就要改 29 个页面——这是必然返工。

**解法：卡面组件必须做成"外壳 + 可替换内核"的两层结构，页面只认外壳。**

```
packages/ui/business/CardArt.vue            ← 页面唯一允许引用的卡面组件（外壳）
├─ 外框：稀有度边框/星级 RarityBadge/光效/新卡角标/尺寸与圆角
├─ 判定：card.image 有值且加载成功 → 渲染 <image>（CDN 图）
│        否则（image 为空、404、加载失败、超时）→ 渲染 CardPlaceholder
└─ 重试：加载失败记一次埋点后不再重试（避免 CDN 故障时 29 页各刷 N 次）

packages/ui/business/CardPlaceholder.vue    ← 占位内核（矢量、零请求）
└─ 输入：card.style（silver/bronze/gold/sea/god/goddess/hades）+ card.color
   输出：与题材无关的**几何构图**（同心环 / 分层斜切 / 点阵 / 光晕 / 稀有度纹理），
        颜色取自 color（通过 --card-main 注入），纹样只由 style 决定
```

| 约束 | 具体要求 | 为什么 |
|---|---|---|
| **页面只引 `CardArt`** | ESLint 自定义规则 `no-direct-card-art`：业务页面出现 `ui/business/CardPlaceholder` 或裸 `<image :src="card…">` 即报错 | 这是"美术到位后不用改页面"的**唯一保障**；靠人记必然漏 |
| **占位渲染必须是矢量、零请求** | 纯 CSS/SVG 形状（禁 `canvas` 画文字，禁 base64 位图）；单卡 DOM 节点 ≤ 20 | 图鉴一屏 20 张卡，位图占位会瞬间打出几十个请求，且小程序包体会被撑大 |
| **占位不得含任何题材轮廓** | 原型 `prototype/js/ui.js:43-75` 的 `carSVG()` 是"汽车轮廓 + 稀有度配色"，那是内测题材；**抽象成与题材无关的几何构图**（不要保留车、不要保留任何可识别物体） | 直连 D12 的"不绑 IP"口径：占位卡面本身就是最容易踩版权的地方 |
| **真实卡面走 CDN** | `card.image` 为 `https://cdn…/cards/{hash}@2x.webp`；包内 **0 字节**；小程序域名需配 downloadFile 白名单 | 与 6.4 包体预算一致 |
| **IP 替换是一道发布门禁** | 公开发行构建（`mode=release`）时校验 `card.image` 与 `card.style`：若命中"内测题材素材清单"（`build-config/ip-denylist.json`）→ **构建失败** | 让"发行前必须换掉"从口头承诺变成 CI 断言 |

> **占位 ≠ 难看**：7 套主题下占位卡面同样要参与视觉一致（外框与光效来自 design-tokens、稀有度色来自 `--rarity-*`），因此**占位态就可以做视觉回归基线**——美术到位后只需要重跑一次基线，样式回归仍然可控。

#### 1.6.2 小程序端落地（代码级结论，不是"注意兼容"）

微信小程序 WXSS **对 `:root` / `html` 选择器支持不完整**，不能照搬 Web 的 `document.documentElement.setAttribute('data-theme', id)`。落地做法固定为下面这一套（三端统一，条件编译只在 `platform/adapters/theme.ts`）：

```vue
<!-- apps/user-uniapp/src/pages/**/index.vue —— 每个页面根节点唯一写法 -->
<template>
  <view class="page-root" :class="'theme-' + themeId">
    <!-- 页面内容 -->
  </view>
</template>
<script setup lang="ts">
import { useTheme } from '@/composables/useTheme'
const { themeId } = useTheme()   // 来自 Pinia settings store，默认 'goldcloth'
</script>
```

```css
/* dist/tokens.css 编译到小程序后的实际形态 */
/* ① 变量挂在 page（小程序真正的根节点）上，作为"无主题类"时的兜底 */
page {
  --bg-0: #0a0804; --text-1: #f2ead6; --accent: #e8c15a; /* … base = goldcloth */
}
/* ② 每套主题一个类选择器组，作用在页面根 view 上 */
.theme-goldcloth { --bg-0: #0a0804; --accent: #e8c15a; /* …约 50 个 */ }
.theme-fresh     { --bg-0: #f3f6f8; --accent: #1a9a96; /* … */ }
/* ③ 禁止出现 :root —— 构建时 Stylelint 自定义规则 `no-root-selector-on-mp` 直接报错 */
```

| 端 | 切换机制 | 说明 |
|---|---|---|
| H5 / App | 根节点写 `class="theme-xxx"`（**同样不用 `documentElement`**，除非需要"主题色影响浏览器 UI 色"时额外 `setAttribute`） | 三端同一套逻辑，减少分叉 |
| 微信小程序 | **只能**用页面根 view 的 `:class="'theme-' + themeId"` | 小程序无 `document`；`page` 选择器可写变量但**不能动态切类**，故必须由根 view 承载 |
| 兜底 | `page { }` 内写默认主题（goldcloth）全套变量 | 首屏渲染到 JS 就绪之间不会出现"无变量"白屏/黑字 |

**实施要点**

- 主题 id 存 `storage` + 用户服务端设置（`user_settings.theme`），**登录后以服务端为准**，未登录用本地值；切换主题不重新请求页面，仅响应式替换根节点 class（`useTheme()` 返回 `computed`）。
- 主题切换必须与抽卡演出**互斥**：`drawFlowMachine` 非 `idle` 时禁用主题切换入口（避免演出中换色导致动画错乱）。
- 主题 **不影响"稀有度语义色"的含义**：`--rarity-5` 在任何主题下都必须是"金色系且与背景对比度达标"，只允许明度/饱和度微调。这是"三端视觉一致"的底线。

#### 1.6.3 ★ WCAG 对比度验收门禁（设计令牌的硬门槛）

`fresh` 是唯一的浅色主题，且原型中浅色主题的若干组合**未达 AA**。因此把"对比度"提升为**设计令牌的验收门禁**：新增/修改任何主题都必须通过下表口径，否则构建阻断。

**判定口径**：WCAG 2.1 —— 正文（<18.66px 常规字重 / <24px 粗体）**≥ 4.5:1**；大字号（≥18.66px 或 ≥24px 粗体）与 UI 图形 **≥ 3:1**。本项目要求：**正文级变量（`--text-1/2`）在 `--bg-0` 与 `--bg-card` 上必须 ≥4.5**；`--text-3`（辅助文字）**必须 ≥3.0 且仅用于大字号/次要位置**；按钮文字与背景 ≥4.5（按钮文字是正文级信息，不接受"大字号豁免"）。

**`goldcloth`（默认深色）实测——全部通过（AA）**

| # | 前景 / 背景 | 令牌组合 | 对比度 | 结论 |
|---|---|---|---|---|
| 1 | 正文 / 页面底 | `--text-1` on `--bg-0` | **17.43:1** | ✅ AAA |
| 2 | 正文 / 卡片 | `--text-1` on `--bg-card` | **15.91:1** | ✅ AAA |
| 3 | 次要文字 / 底 | `--text-2` on `--bg-0` | **9.76:1** | ✅ AAA |
| 4 | 辅助文字 / 底 | `--text-3` on `--bg-0` | **4.76:1** | ✅ AA |
| 5 | 主色文字 / 底 | `--accent` on `--bg-0` | **11.63:1** | ✅ AAA |
| 6 | 按钮文字 / 主色 | `--text-inv` on `--accent` | **10.64:1** | ✅ AAA |
| 7 | 危险色 / 底 | `--danger` on `--bg-0` | **6.34:1** | ✅ AA |
| 8 | R 星级文字 / 星底 | `--rarity-3` on `--rarity-3-bg` | **8.76:1** | ✅ AAA |
| 9 | SR 星级文字 / 星底 | `--rarity-4` on `--rarity-4-bg` | **6.67:1** | ✅ AA |
| 10 | SSR 星级文字 / 星底 | `--rarity-5` on `--rarity-5-bg` | **10.70:1** | ✅ AAA |

**`fresh`（浅色）——修订前实测：4 项 FAIL + 7 项仅达 3:1**

> 原型 `css/themes.css` 的 `[data-theme="fresh"]` 是唯一浅色主题，其配色未做无障碍校验。下表是**修订前**的真实数值（v1.3 报告的那批数）。

| # | 前景 / 背景 | 令牌组合 | 修订前对比度 | 结论 |
|---|---|---|---|---|
| 1 | 正文 / 页面底 | `--text-1` on `--bg-0` | 13.61:1 | ✅ AAA |
| 2 | 正文 / 卡片 | `--text-1` on `--bg-2` | 14.78:1 | ✅ AAA |
| 3 | 次要文字 / 底 | `--text-2` on `--bg-0` | 6.26:1 | ✅ AA |
| 4 | 辅助文字 / 底 | `--text-3` on `--bg-0` | 3.22:1 | ⚠️ 仅 3:1 |
| 5 | 主色文字 / 底 | `--accent` on `--bg-0` | 3.17:1 | ⚠️ 仅 3:1 |
| 6 | 按钮文字 / 主色渐变顶 | `--text-inv` on `--grad-btn` 顶 `#2abab4` | **2.39:1** | ❌ FAIL |
| 7 | 警示色 / 底 | `--warning` on `--bg-0` | **2.18:1** | ❌ FAIL |
| 8 | R 星级文字 / 星底 | `--rarity-3` on `--rarity-3-bg` | **2.93:1** | ❌ FAIL |
| 9 | SSR 星级文字 / 星底 | `--rarity-5` on `--rarity-5-bg` | **2.02:1** | ❌ FAIL |
| 10 | SR 星级文字 / 星底 | `--rarity-4` on `--rarity-4-bg` | 3.89:1 | ⚠️ 仅 3:1 |
| 11 | 成功色 / 底 | `--success` on `--bg-0` | 3.29:1 | ⚠️ 仅 3:1 |
| 12 | 危险色 / 底 | `--danger` on `--bg-0` | 3.52:1 | ⚠️ 仅 3:1 |

**`fresh` 修订后色值（写入 `themes/fresh.json`，v1.4 已定稿）**

| 变量 | 原型值 | **修订值** | 复测对比度 |
|---|---|---|---|
| `--accent` | `#1a9a96` | **`#0f7d79`** | 4.57（on `--bg-0`）✅ |
| `--grad-btn` | `#2abab4 → #158a86` | **`#14827d → #0b6a66`** | 白字 **4.65 / 6.43** ✅ |
| `--grad-btn-2` | `#4a90e8 → #2260c8` | **`#2470cc → #1a4f9e`** | 白字 **4.92**（顶）✅ |
| `--warning` | `#d4a02a` | **`#8f6a12`** | 4.57 ✅ |
| `--rarity-3` | `#3a8ad0` | **`#1f5f9e`** | 亮停 5.26 / 暗停 **4.51** ✅ |
| `--rarity-4` | `#8a4ad4` | **`#6a2fb0`** | 亮停 5.90 / 暗停 **4.76** ✅ |
| `--rarity-5` | `#d4a02a` | **`#7d5a0c`** | 亮停 5.36 / 暗停 **4.64** ✅ |
| `--success` | `#1a9a6a` | **`#127a52`** | 4.92 ✅ |
| `--danger` | `#e05252` | **`#b53232`** | 5.58 ✅ |
| `--accent-2`（链接） | `#2a7ae0` | **`#1f68c9`** | 4.98 ✅ |
| `--info` | `#2a7ae0` | **`#1f68c9`** | 4.98 ✅ |
| `--accent-3`（强调） | `#e07a3a` | **`#a8551a`** | 4.86 ✅ |
| `--text-3`（辅助） | `#7a8c94` | **`#5c6f78`** | 4.84 ✅ |
| `--focus`（焦点环） | `#1a9a96` | **`#0f7d79`** | 4.57 ✅ |

**未改动的变量（明确说明，避免"悄悄改了一堆"）**：`--bg-0/1/2/3`、`--text-1`、`--text-2`、三个 `--rarity-*-bg` 渐变、`--shadow*`、`--glow*`、`--line*`、`--grad-hero`、`--grad-banner`。**浅色底与层次没有被动过**，所以"清新浅色"的整体观感由底色承担、不受影响。

**复测结论：21 组组合（比门禁的 12 组更严）全部 ≥ 4.5:1，FAIL = 0。**
- 正文/卡片 13.61 / 14.78；次要 6.26；辅助 4.84
- 主色文字 4.57；按钮字四组 4.65 / 6.43 / 4.92 / 4.96（含 `--accent` 实底）
- 危险 5.58、成功 4.92、警示 4.57、信息 4.98、链接 4.98、强调 4.86
- 稀有度三档 × 渐变亮/暗两个停点：R 5.26/4.51、SR 5.90/4.76、SSR 5.36/4.64

> **观感是否被改坏（如实说明）**：主色从"明亮青绿 `#1a9a96`"变为"深青玉 `#0f7d79`"，明度降约 18%、饱和度略降。它**仍然是青色相**（H≈176°），在白色卡片上呈现"墨青"，识别度没有问题；但**不如原来跳**。如果品牌侧坚持要更亮的青绿，替代方案（不是放宽门禁）是：① 新增 `--accent-fill: #2abab4`，**只用于大面积装饰块/光晕/描边**，绝不做文字底或按钮底；② 文字与按钮一律走 `--accent` / `--grad-btn`。这样"亮色"仍在画面上，而达标的是必须达标的那部分。
>
> **不要用"调亮度让所有色都到 4.5"的粗暴做法**：`--rarity-5` 与 `--warning` 同源于 `#d4a02a`，但一个要落在金色星底（`#f0dca8`）上、一个落在页面底（`#f3f6f8`）上，因此**必须拆成两个值**（`#7d5a0c` / `#8f6a12`）。这也是"稀有度色不许跨主题共享一个常量"的反例。


**门禁执行方式**

| 环节 | 动作 |
|---|---|
| 构建期 | `build.ts` 内置对比度计算（WCAG 相对亮度公式），对每套主题跑固定 **21 组**组合（12 组正文级 + 稀有度三档 × 亮/暗停点 + 四类按钮底），任一 <4.5 输出**构建失败**；<5.5 的项写入 `dist/contrast-report.md` 供设计复盘 |
| CI | `pnpm --filter @app/design-tokens test` 跑同一套断言；新增主题未过门禁不允许合并 |
| 设计侧 | 新主题先在 Figma 侧用同一公式自测，再提 PR。**`fresh` 已于 v1.4 完成修订**（14 个变量、21 组全过），结论见上表；此前的 4 项 FAIL 已归零（**原型是交互事实来源，但不是无障碍事实来源**——此处以 WCAG 为准则修正配色，版式与交互不变） |

> **为什么把这条写成硬门禁**：抽卡系统的关键信息（概率数值、余额、消耗、风险提示）全部是文字。浅色主题下按钮文字 2.39:1 意味着户外光下基本看不清——这不是"美观问题"，而是**消费类产品的可用性与合规披露有效性问题**（概率/限额提示看不清 = 披露无效）。


### 1.7 H5 在桌面浏览器的适配策略

| 维度 | 策略 |
|---|---|
| 布局 | 移动优先 + 三档断点：`<768`（手机，单列/全宽）、`768~1023`（平板，双列）、`≥1024`（桌面，内容居中 + 最大宽度 **1120px** + 左右留白 `calc((100vw - 1120px)/2)`） |
| 十连布局 | 十连结果网格：手机 **3×4**（呼吸感）→ 桌面 **5×2**（横向扫视更快）；由 `useGridLayout()` 统一返回 `cols/rows/gap`，小程序/App 固定 3×4 |
| 交互差异 | PC 增加 `:hover` 卡面抬升 + 稀有度光晕（`@media (hover: hover)` 能力查询，避免移动端误触发）；键盘可达：卡池列表/Tab 切换支持 `Tab/Enter/Esc`，抽卡按钮 `focus-visible` 描边；不做右键菜单 |
| 动画性能 | H5/App 用 `transform + opacity`（合成层），禁止动画 `width/height/top/left`；十连同时翻牌时**最多 3 个动画并发**，其余排队（低端机策略），由状态机节流 |
| 首屏体积 | 抽卡页独立分包（见 6.4）；卡面图用 WebP + CDN 按需尺寸；首屏 JS < 200KB(gz) |
| 字体/渲染 | 禁止依赖系统不存在的字体；数字用等宽回退栈，避免概率数值抖动 |

**三端差异清单（浓缩版，完整表见 6.5）**：安全区（iOS 底部 `env(safe-area-inset-bottom)` / 小程序 `custom-nav` 高度）、状态栏/导航栏（小程序必须自定义导航）、滚动容器（小程序页面根节点不能 `overflow:hidden` 配 `100vh`，改用 `scroll-view`）、包体（小程序主包 ≤2MB、总包 ≤20MB，必须分包）、图片（小程序 base64 小于 40KB 宜内联，避免过多网络请求）、手势（小程序禁用 `touchmove` 默认行为需 `catchtouchmove`）、返回栈（小程序页面栈最多 10 层，结果页用 `redirectTo` 而非 `navigateTo`）。

### 1.8 用户端与后台的"共享边界"

| 共享 | 不共享 |
|---|---|
| `packages/shared/types`（DTO） | 页面 / 组件 |
| `packages/shared/constants`（错误码、枚举、稀有度） | 状态管理（Pinia store 各自实现） |
| `packages/shared/format`（时间/概率格式化） | UI 库（后台 Element Plus，用户端自研） |
| `packages/shared/api`（SDK，注入不同 HttpClient） | 构建配置 |
| `packages/design-tokens`（后台仅取色板，布局不用 rpx） | 路由体系 |

---

## 2. B. 服务端高并发方案

### 2.1 设计哲学：把"强一致"压缩到一个 Redis 单 key 的原子脚本内

抽卡的并发本质：**同一用户的钱包 + 保底计数 + 限量库存是三个共享可变状态**。
传统做法（`SELECT ... FOR UPDATE` + 事务 + 扣库存）在 3 万抽/s 下必然打爆 MySQL。本方案的核心取舍：

> **同步链路（P99 < 150ms）只包含：网关校验 → 应用内存 → Redis 单脚本 → 返回。MySQL 完全移出同步链路。**

| 数据 | 一致性要求 | 存储位置（真相） | 同步/异步 | 说明 |
|---|---|---|---|---|
| **货币/抽卡券扣减** | **强一致**（不允许超扣） | Redis Hash（余额）+ MySQL 异步流水 | 同步（Lua 内 DECRBY 前校验 ≥0） | Redis 是"运行期真相"，MySQL `user_currency` 为"结算账本"，靠扣费流水 + 定时对账校准 |
| **保底计数/软硬保底状态** | **强一致**（多抽/少抽即资损或客诉） | Redis Hash | 同步（Lua 内 HSET） | 状态极小（<200B），天然适合 Redis |
| **限量卡库存** | **强一致**（不允许超卖） | Redis 分段 String（DECR） | 同步（Lua 内） | 售罄后由定时任务回写 MySQL 作为账本 |
| **抽卡流水（draw_record）** | 最终一致 | MySQL（异步） | **异步 MQ** | 丢失可通过 Redis 结果缓存 + 客户端重试补偿；不允许阻塞抽卡 |
| **已获得卡牌（user_card）** | 最终一致 | MySQL | 异步（按 user+card upsert） | 图鉴展示延迟 1~2s 可接受，前端用"本地乐观插入"消除感知 |
| **图鉴统计/收集率** | 最终一致 | MySQL + Redis 计数器 | 异步 | — |
| **埋点/BI** | 最终一致 | Kafka → ClickHouse | 异步 | 与业务库彻底隔离 |
| **幂等占位** | 强一致（防重复扣费） | Redis String（自描述前滚日志） | 同步 | TTL **30min**（须覆盖崩溃补偿窗口，见 2.3 第 7 点） |

> **边界原则一句话**：**"影响用户资产与抽卡结果的写"必须同步且原子；"用于查询与统计的写"全部异步。**

### 2.2 抽卡接口全链路

```
Client
  │  POST /api/v1/draw/execute  { poolId, times: 1|10, requestId, payType }
  ▼
[APISIX 网关]
  ├─ JWT 校验（本地公钥验签，不回调）
  ├─ 三级限流：用户(10 QPS) / IP(60 QPS) / 卡池(全局令牌桶) 
  ├─ 幂等前置（可选，网关层 SETNX 快速拒绝明显重放）
  └─ 熔断（draw-service 错误率 > 5% 时快速失败）
  ▼
[draw-service Pod ×N（NestJS 11 / Node.js 24，无状态）]
  ├─ 1. 参数与风控校验（zod schema，与前端共用同一份——见 5.6 契约真源）
  ├─ 2. 卡池配置：lru-cache 进程内 L1 读取（命中率 > 99%，key = poolId:version）
  │      未命中 → 自建 single-flight 收敛 → 只放 1 个请求穿透到 Redis L2 → 其余 await 同一个 Promise
  │      L2 也未命中 → DB（极罕见，配置发布时已预热）
  ├─ 3. seed 生成：crypto.randomBytes(8).readBigInt64BE() → long → 落库备查（不用 Math.random）
  ├─ 4. ★ 单次 Redis EVAL（Lua，ioredis defineCommand 注册，自动 EVALSHA 复用脚本缓存）
  │      幂等占位 + 扣费 + 保底推进 + 稀有度/UP 决策 + 限量库存扣减
  │      返回：稀有度序列、UP 命中序列、pity 快照、余额、幂等状态
  ├─ 5. 同稀有度内选卡（纯内存权重轮盘，读 L1 配置，无状态、纯函数 → 可前滚重算）
  ├─ 6. 组装响应（卡牌详情、稀有度表现、pity 进度、新卡标记）
  ├─ 7. 异步：kafkajs producer.send() —— **不 await 阻塞响应**；失败进本地 outbox 表由 BullMQ 重投
  └─ 8. 写 Redis 结果缓存 result:{userId}:{requestId}（TTL 10min，供重复请求直接返回）
  ▼
响应 200 { code:0, data: { batchId, cards[], pity, currency } }
  ▼
[Kafka Consumer 组（apps/consumers，按消费组隔离）]
  ├─ persistence-consumer：批量(200 条/500ms) 写 draw_record + draw_batch + upsert user_card
  ├─ stats-consumer：图鉴收集率、卡池出货统计（Redis 计数 + 定时刷 DB）
  ├─ es-sync-consumer：写 Elasticsearch（运营后台时间维度查询）
  └─ bi-consumer：埋点 → ClickHouse
  ▼
[apps/jobs · @nestjs/schedule（cron）+ BullMQ（repeatable jobs，跨 Pod 不重复执行）]
  ├─ 每 10 秒：扫描幂等键 PENDING 超时批次 → 崩溃补偿（见 2.3 第 7 点，BullMQ repeatable）
  ├─ 每分钟：Redis 余额/保底状态 → MySQL 快照对齐（增量）
  ├─ 每小时：扣费流水 vs 余额 对账，异常告警 + 自动冲正
  ├─ 每 5 分钟：限量卡库存 Redis → MySQL 回写
  └─ 每日：90 天前流水归档至 ES/OSS，热表清理
```

**★ Node.js 事件循环硬约束（热路径硬约束，Code Review + ESLint 必查）**

> 前提认知：Node 单进程 = 单事件循环 = **一次同步阻塞就冻结该实例上的全部在途请求**。抽卡是 IO 密集型（等 Redis、等网络），本应非常适合 Node；但**只要有任何一处同步 CPU 重活混进热路径，P99 会从 120ms 直接跳到秒级**，而且这种故障在本地测试完全看不出来。所以下面的约束不是"建议"，是红线。

| 约束 | 具体要求 | 为什么 |
|---|---|---|
| **热路径禁止同步 CPU 重活** | 禁大对象深拷贝（`structuredClone`/`JSON.parse(JSON.stringify())`）、禁大数组 `.sort()`、禁正则回溯（避免嵌套量词，长文本用 `indexOf`）、禁同步 `crypto.pbkdf2Sync`/`scryptSync` | 事件循环是共享资源，1 次 50ms 的同步计算会让**该 Pod 上所有并发请求**各多等 50ms |
| **禁止 `JSON.parse/stringify` 处理超大配置** | 卡池配置在**发布时预编译**为扁平数组（数字序列化），热路径只做下标读取；Lua 侧直接吃扁平 ARGV，不做 `cjson.decode` | 200 张卡的嵌套 JSON 每次 parse ≈ 1~3ms，5000 QPS 下等于自毁事件循环 |
| **内存上限与 K8s limit 对齐** | `NODE_OPTIONS=--max-old-space-size=768`，对应 Pod `limits.memory: 1Gi`（留 25% 给堆外/RSS 波动） | Node 默认堆上限按物理机内存推算，容器里会**远超 limit → 内核 OOMKilled**，表现为 Pod 随机重启、P99 周期性尖刺 |
| **必须监控 event loop lag** | `perf_hooks.monitorEventLoopDelay({resolution:20})` 采样，暴露为 Prometheus histogram；**P99 > 50ms 告警，P99 > 200ms 视为事故** | 这是 Node 唯一能提前发现"事件循环被阻塞"的指标，没有它就只能等用户投诉 |
| **多核用 K8s 多副本，不用 cluster 模块** | 1 Pod = 1 Node 进程，靠 HPA 扩副本；**禁止 `cluster` 模块 / PM2 cluster** | ① 容器内 cluster 会让内存 limit 由 N 个 worker 分摊，OOM 时整组一起死，故障域放大；② 监控口径混乱（每个 worker 一套指标，聚合语义不清）；③ 优雅退出/滚动更新难以保证在途请求不丢 |
| **禁 `await` 在循环内串行** | CI 强制 ESLint `no-await-in-loop`；批量 IO 用 `Promise.all` + 并发上限（`p-limit`，Redis 批量建议 ≤50 并发） | 十连落库、批量回补等场景若写成 `for...await`，10 次 RTT 串行累加直接击穿 P99 目标 |
| **禁 `new Redis()` 每请求** | ioredis 连接**必须在 DI 容器内单例复用**（NestJS provider scope = singleton）；禁止 `Redis.createClient()` 出现在业务代码 | 每条连接 ≈ 一次 TCP 握手 + 独立 socket 缓冲，每请求新建会在峰值下打爆 Redis `maxclients`（默认 10000） |
| **限流与背压** | 应用层连接池上限（`maxConnections`）、Kafka producer `queue.buffering.max.messages` 显式设置；超限快速失败而非无限排队 | Node 没有"线程池排队"这个天然背压，无上限排队会吃光内存然后 OOM |
| **响应压缩与序列化** | 网关启用 Brotli（十连 4KB → ~1.2KB）；热路径用预编译的 `fast-json-stringify` 或直接拼装（避免通用 `JSON.stringify` 的遍历开销） | 直接省 70% 出向带宽（峰值 160Mbps → ~50Mbps），并减少序列化 CPU |
| **禁全局可变状态** | 卡池配置等"只读"数据用 `Object.freeze`；禁止在 module 级变量缓存按用户维度的数据 | 多副本 + 后续可能引入多进程时，模块级状态就是一致性 bug 的温床 |
| **大对象复用** | 高频拼接用 `Buffer` 复用 / 预分配数组；避免在热路径创建大闭包 | 减少 GC 压力（Node 的 GC 停顿虽短但频率高），降低 event loop lag 抖动 |

> 以上 12 条以 **ESLint 自定义规则（`no-await-in-loop`、`no-sync-crypto`、`no-restricted-imports` 禁 ioredis 直连）+ PR 模板 checklist + autocannon 压测门禁（P99 超阈值即阻断）** 三重落地，违反即阻断合并。**Node 的性能纪律只能靠工具强制，靠"注意一下"必然失守。**

### 2.3 ★ 保底计数的并发正确性（核心难点）

**问题**：同一用户并发发起 3 个十连，若三次都读到 `pity=89` 且硬保底是 90，会连出 3 张保底卡 —— 严重资损。跨 3 个 Pod 实例时本地锁完全无效。

**候选方案对比：**

| 方案 | 正确性 | 性能(峰值) | 复杂度 | 结论 |
|---|---|---|---|---|
| 分布式锁（`redlock` / ioredis 的 `SET NX PX` + 租约续期） | 正确 | 差：每抽 2 次额外 RTT + 锁竞争 + 锁超时风险 + 租约续期失败即双写 | 中 | 淘汰 |
| 用户级串行队列（每用户一个队列，单消费者） | 正确 | 中：需自建调度，Pod 扩缩需 rebalance，积压时延迟不可控 | 高 | 淘汰 |
| DB 悲观锁 / 乐观锁版本号 | 正确 | 极差（DB 进同步链路） | 低 | 淘汰 |
| **Redis Cluster hash tag + Lua 单脚本**（推荐） | **正确** | **优**：同用户请求落到同一 slot，Redis 单线程执行 Lua 天然串行，零额外 RTT | **低** | **采用** |

**实现要点：**

```lua
-- KEYS[1] = {u:U10086}:pity:POOL_A     -- Hash: cnt(总计数) soft(软保底计数) up(大保底标记) win(是否已中UP)
-- KEYS[2] = {u:U10086}:cur               -- Hash: gem / ticket
-- KEYS[3] = {u:U10086}:idem:{requestId}  -- String: 幂等占位（值内含"前滚恢复所需的全部输入与第1层结果"，见第 7 点）
-- KEYS[4..k] = {u:U10086}:stock:{cardId}:{seg}   -- 限量卡分段库存（仅命中限量层才访问）
-- ARGV: seed, times, payType, costPerDraw, rules(扁平编码), rarityTable(扁平编码), idemTtlMs
```
1. **hash tag 设计**：所有该用户的 key 统一前缀 `{u:<userId>}`，Redis Cluster 保证同 slot → 单线程串行 → **跨实例线性一致性**，无需任何锁。
   > ⚠️ **ioredis Cluster 实现强约束（最容易踩的第一号坑）**：Cluster 模式下 **所有 KEYS 必须在调用时显式传入**（`redis.drawScript(keys.length, ...keys, ...args)`，ioredis 据 keys 做 slot 校验并路由），**绝对禁止在脚本内用 `..` 拼接 key 名再访问**（如 `redis.call('GET', 'stock:'..ARGV[1])`），否则 Redis 无法预判 slot，直接抛 `CROSSSLOT Keys in request don't hash to the same slot`。同理禁止脚本内 `KEYS *` / `SCAN`。
   > ⚠️ **由此产生的设计取舍（必须知晓）**：全局限量库存的 key 天然属于"卡池维度"（`{stock:<poolId>}:...`），**与用户维度 key 不同 hash tag，无法放进同一个脚本**。因此 **限量库存扣减拆为独立的第二段 Lua**（见 2.4"两段式库存扣减"）。这**不影响**首版——限量卡默认关闭（D8），该路径不启用；一旦开启限量，走两段式预扣/回补，正确性由补偿与对账保证。
2. **幂等**：先 `SET idem:{requestId} <见第 7 点的自描述值> NX PX 1800000`；返回 nil 表示已存在 → 脚本立即返回 `{idem=1}`，应用层读取该键的值判断是 `DONE`（直接返回缓存结果）还是 `PENDING`（进入"处理中"分支，见第 7 点）。
3. **PRNG 可复现**：**绝不用 `redis.call('TIME')` 或 `math.random`**（主从/重放不可复现）。由 Node 侧生成 `seed`（`crypto.randomBytes(8).readBigInt64BE()`，**不用 `Math.random()`——它不是密码学安全的，且跨版本不保证序列**）传入，Lua 内实现 `xorshift32` 纯函数 PRNG，整个脚本的随机序列由 `seed` 唯一决定。
4. **保底推进在脚本内完成**：脚本内按 `times` 循环逐抽推进 `cnt/soft/up`，**跨抽共享状态**，一次脚本即完成十连全部 10 抽的保底状态迁移（这是"十连必出 SR+" 能正确实现的前提）。
5. **配置快照一致性**：`rules` 与 `rarityTable` 由应用层从 L1（`lru-cache`）取出并**随 ARGV 传入**（不额外读 key），保证"一次抽卡只用一个版本的规则"；响应中返回 `poolVersion + algorithmVersion` 供审计。
   > ⚠️ ARGV 体积约束：扁平编码后的权重表必须 **≤ 4KB**（一个卡池的正常规模远低于此）。超过时说明卡池配置异常，应用层应在配置发布阶段就拦截，而不是让热路径变大。**ioredis 传参用字符串/数字，禁止传嵌套对象**（ioredis 会隐式 `String()` 成 `[object Object]`，静默出错）。
6. **脚本内失败回滚**：脚本内任一校验失败（余额不足/库存扣减失败）→ 在**同一脚本内**执行反向操作（Redis 脚本本身原子，无需跨调用补偿）。
7. **★ 崩溃窗口的消除：脚本内"预写意图 + 第 1 层结果"**（解决原方案未定义的 SLA 缺口）

   **问题**：Lua 已完成扣费与保底推进，若应用进程在"拿到返回值之后、写库/写结果缓存之前"崩溃（OOM、Pod 被驱逐、GC 后进程被杀、节点宕机），幂等键会停在 `PENDING`，用户在这期间重复点抽卡只会收到"处理中"，且**已经扣费却看不到卡**——这是不可接受的资损与信任损失。

   **根治手段：把幂等键从"标记"升级为"自描述的前滚日志"**。脚本在返回前，把**恢复所需的全部输入 + 第 1 层（稀有度/UP/限量）结果**一并写回幂等键：

   ```lua
   -- 脚本末尾（与扣费同一原子操作内）
   redis.call('SET', KEYS[3],
     'PENDING|'..seed..'|'..algorithmVersion..'|'..configHash..'|'..
     cjson.encode(pitySnapshotBefore)..'|'..cjson.encode(raritySeq)..'|'..
     cjson.encode(upSeq)..'|'..cjson.encode(balanceAfter),
     'PX', 1800000)
   ```

   由于 `SET` 与 `DECRBY/HSET` 在**同一个 Lua 脚本内原子执行**，只要脚本提交成功，恢复所需数据就一定存在。**崩溃窗口从"扣费后 → 落库前"（数秒）压缩到"脚本返回后 → 第 2 层选卡前"（纯内存、无副作用、可重算）。**

   **为什么要"前滚重算"而不是"回滚扣费重放"**：
   - 回滚需要一次反向 Lua（`INCRBY` 余额 + 还原 `pity`），但这期间用户可能已经又抽了一发，还原 `pity` 会**覆盖掉后续合法推进**，并发正确性极难保证；
   - 而第 2 层（同稀有度内选卡）是 `seed + pitySnapshot + 配置` 的**纯函数**，任何 Pod 重算结果必然一致 —— 天然幂等、可验证、可审计。
   - 结论：**采用前滚（forward-roll）重算，永不回滚扣费。** 用户资产安全优先于"少扣一次"。

   **具体 SLA 数值（硬指标）**

   | 参数 | 取值 | 说明 |
   |---|---|---|
   | 幂等键 TTL | **1800 s**（30 分钟） | 必须 ≥ 补偿最大耗时；不再是原方案的 600s |
   | `PENDING` 判定为"正常处理中"的阈值 | **15 s** | 正常业务 P99 为 150ms，15s 是 100 倍余量；超过即视为异常进程 |
   | 补偿任务扫描频率 | **每 10 s 一次**（`apps/jobs` · BullMQ repeatable job，多副本下由 Redis 保证只跑一份） | 用 ZSET `idem:pending:{0..7}` 做时间索引，`ZRANGEBYSCORE -inf (now-15s) LIMIT 0 200`，避免 `SCAN` 全库 |
   | 单次扫描批量 | 200 条 / 分片 / 轮次 | 8 个分片按 `userId % 8` 归属，补偿本身可水平并行 |
   | 补偿重试 | 指数退避 **1s / 5s / 30s，最多 3 次** | 重试仍失败 → 写 `draw_recover_failed` 表 + 企业微信/钉钉告警 |
   | **用户可感知恢复 SLA** | **P99 < 20 s，P99.9 < 60 s** | 从"脚本提交成功"到"结果可查"的最长耗时承诺 |
   | 超时 60 s 仍未恢复 | 进人工队列 | 客服侧可见，可一键触发"补发"（同样走前滚重算，不重复扣费） |
   | 每小时对账兜底 | 比对 `Σ扣费流水` vs `余额`、`pity` vs 流水回放 | 发现"已扣费但无 `draw_record`" → 自动前滚补发（幂等：`batchId` 唯一） |

   **用户侧兜底话术（三端统一，写在 `shared/constants/messages.ts`）**

   | 场景 | 接口返回 | 前端表现 |
   |---|---|---|
   | 重复请求，原请求仍在处理（<15s） | `30006 抽卡处理中，请勿重复提交` | **不弹错误弹窗**，按钮置为"处理中…"禁用态，静默轮询 `GET /api/v1/draw/requests/{requestId}`（U08，每 1s，最多 15 次）；拿到 `state=DONE` 直接跳结果页 |
   | 补偿已接管（15~60s） | `30006`（同上） | 文案升级为"正在为你确认抽卡结果，请稍候（不会重复扣费）"；U08 返回 `state=PENDING` + `preDeductAmount` |
   | 补偿成功 | `GET /api/v1/draw/requests/{requestId}` 返回 `state=DONE` | 正常进入结果页，用户无感知 |
   | 超 60s 转人工 | `30015 抽卡结果确认中，稍后自动到账` | "这笔抽卡正在确认中，结果会自动到账，**请勿重复抽卡**"；首页挂"待确认"角标，轮询 `/draw/records` 直到出现该 `batchId` |
   | 余额已扣但确认失败（极端） | 客服工单 | 补偿任务 + 客服"一键补发"，均走前滚重算 |

   > **保证陈述**：在这套机制下，**不存在"扣了钱拿不到卡"的终态**。最坏情况是"延迟到账"（≤60s 自动，超出则人工补发），且绝不重复扣费、绝不重复发卡。

### 2.4 限量卡库存：分段 + 两段式预扣 + 防超卖

> **前提**（Redis Cluster slot 约束，见 2.3 第 1 点）：用户维度 key 与卡池维度 key 不在同一 slot，因此库存扣减**无法**与"扣费+保底推进"放进同一个 Lua。采用**两段式**：脚本 A（用户 slot）先记账"待扣库存意图"，脚本 B（卡池 slot，hash tag `{stock:<poolId>}`）再原子扣减；B 失败则由 A 的反向操作撤销。首版限量卡关闭（D8），该路径不启用。

| 问题 | 解法 |
|---|---|
| 单 key 热点（热门限量卡 3 万 QPS 打同一 key） | **分段库存**：库存 1000 张 → 拆 64 段（每段 ~16 张），key = `{stock:<poolId>}:<cardId>:<seg{0..63}>`。Lua 内用 PRNG 轮询起点遍历选段 DECR，负载分摊到 64 个 key |
| 两段式的一致性 | 脚本 A 命中限量层时：① 在 `{u:<id>}:pendingStock` 写入 `requestId\|cardId\|seg`（同一 slot，原子）② 调用脚本 B 扣库存 ③ B 返回成功后，清理 pendingStock 标记；**若 ③ 之前进程崩溃**，由 2.3 第 7 点的补偿任务读到 pendingStock 标记，重试 B（B 脚本按 `requestId+cardId` 幂等，重复调用不重复扣） |
| 超卖 | DECR 返回值 < 0 立即 `INCR` 回补并跳出，选"降级替代卡"（同稀有度非限量卡），**永不出现负数库存** |
| 全部售罄 | 脚本内先读汇总 key `{stock:<poolId>}:total:<cardId>`（每段耗尽时累加），汇总为 0 则直接跳过限量层，零额外开销 |
| 回滚补偿 | 业务判定需退还（如后续选卡异常）→ 发 Kafka 补偿事件 → 消费者执行 `INCR` 回补 + 记 `stock_compensate_log`（幂等：`requestId + cardId` 唯一）。**进程崩溃导致的未完成不走回滚，走前滚重算（2.3 第 7 点）** |
| 账本一致 | job 每 5 分钟把 64 段 `GET` 汇总写回 MySQL `card_pool_stock`，并校验 `sum(段) + 已发放 = 总库存` |
| 精确余量展示 | 用户端只展示"剩余 > 100 张 / 已告罄"两态，不暴露精确数字（避免高频读热点 + 运营灵活性） |

> 若限量属性实际是"卡池级限量"而非"单卡限量"，则分段键为 `stock:{poolId}:{seg}`，逻辑完全一致。

### 2.5 概率算法与可复现/可审计

**算法：两层权重轮盘 + 保底状态机**

| 层 | 位置 | 内容 | 是否需原子 |
|---|---|---|---|
| 第 1 层：稀有度决策 | **Lua 内** | 按 `rarityTable`（含软保底爬升后的动态权重）抽样；叠加保底规则（硬保底强出、UP 大保底判定、**≥SR 间隔保底：`sinceLastSrAbove + 1 >= srInterval` 时强制 ≥SR**） | **是**（依赖保底状态：跨抽计数） |
| 第 2 层：同稀有度内选卡 | **Node 进程内** | 该稀有度下的卡牌权重轮盘（`pool_card_weight`），排除已下架卡 | 否（纯读配置，且为纯函数 → 可前滚重算） |
| 第 2 层·例外：限量层 | **Lua 内** | 命中限量层时在同一脚本内完成"限量卡选择 + 分段库存 DECR" | **是**（依赖库存） |

#### 2.5.1 ★ Q1：十连必出 ≥4 星必须是"约束"，不是"事后改写"（工程红线）

原型 `prototype/js/gacha.js:81-90` 的实现是：先独立抽完 10 次，再回看这批里有没有 ≥4 星；若没有，就**把某一张 3 星就地改写成 4 星**（并重掷 `cardId`），然后把 `state.since4` 清零。这段代码在浏览器演示里"看起来对"，但**放到服务端会破坏三件事**：

| # | 破坏点 | 具体后果 |
|---|---|---|
| ① | **序列不再由 `seed` 唯一决定** | 改写发生在抽样之后，改写动作依赖 `Math.random()` 与"哪张 3 星是最后一张"这类运行时信息。同一 `seed + algorithm_version + config_hash + pity_snapshot` 重放**得不到同一结果** → 四要素可复现体系（本节下表）**当场失效**，客诉复盘与监管抽查失去依据 |
| ② | **`since4` 清零的口径可能是错的** | 若被改写的不是第 10 抽，则"把 `since4` 归零"抹掉了本该保留的计数。用户会莫名获得一次 4 星保底重置，长期看**实际概率高于公示值**（对用户有利，但对**公示一致性**是硬伤） |
| ③ | **违反"第 2 层选卡是纯函数、可前滚"的分层约定** | 崩溃补偿（2.3 第 7 点）走的是"从 idem 值解析 `raritySeq` → 前滚重算选卡"。若稀有度序列可以被事后改写，则补偿算出的结果与首次响应必然不一致，补偿逻辑失去确定性 |

**结论（写进 `algorithm_version` 文档，任何实现不得偏离）：**

> **"十连必出 ≥4 星"必须作为第 10 抽稀有度判定阶段的输入约束进入 Lua**，判定顺序固定为：
> `i == times(第 10 抽)` 时，若本批前 9 抽的最大稀有度 `< minRarity`，则**直接令 `rarity = max(抽样值, minRarity)`，并把 `pity_type = 4(十连保底)`**；此后所有保底推进（`sinceLastSsr/softPityCounter/upMissCount/since4`）**按这个最终 rarity 正常推进**。
> **禁止**：抽完之后再遍历结果、改写任意一张的稀有度或 `cardId`、或补零任何计数器。

**对应到 Lua 的执行位置**（与 4.1 的"组合生效顺序"完全一致，此处强调其在代码里的落点）：

```lua
-- 循环体内，第 4 步（紧接权重轮盘抽样之后，UP 判定之前）
local rarity = roulette(dynamicWeights)            -- 步骤 3
if (i == times) and (maxRaritySoFar < rule.tenPull.minRarity) then
  rarity = math.max(rarity, rule.tenPull.minRarity) -- 步骤 4：批内约束，写死在判定阶段
  pityType = 4                                      -- 十连保底
end
-- 步骤 5 起：UP 判定 → 限量层 → 推进状态（推进用的是最终 rarity）
```

**三条工程红线（进 PR checklist 与 Code Review 模板）**

1. **服务端禁止出现"抽完再改结果"的代码**。任何 `if 不满足条件 then 结果[i].rarity = x` 形态的写法一律驳回；十连保底只能在"第 10 抽判定的那一刻"生效。
2. **`raritySeq` 一经 Lua 返回即为不可变事实**。Node 侧第 2 层选卡只允许"在给定 rarity 下选哪张卡"，不允许改变 rarity 本身。
3. **回放测试必须逐抽比对 `raritySeq`**，且必须覆盖"前 9 抽全 3 星"的构造用例（用固定 seed 反查构造），断言第 10 抽 rarity ≥ 4 且 `pity_type=4`、`since4=0`。


**可复现四要素（每次都落库）**

| 要素 | 字段 | 作用 |
|---|---|---|
| 随机种子 | `seed` (BIGINT) | 与 algorithm_version 一起可 100% 重放随机序列 |
| 算法版本 | `algorithm_version` (VARCHAR) | Lua 脚本版本 + 权重编码格式版本，规则变更必须升版，旧流水仍可重放 |
| 保底快照 | `pity_snapshot` (JSON) | 抽卡**前**的完整保底状态（cnt/soft/up/win + 跨池共享标记） |
| 配置版本 | `pool_version` (INT) + `config_hash` | 指向不可变的配置快照，避免"用新配置解释旧流水" |

**审计链路**：后台"流水查询 → 详情 → 一键重放"。重放器读取 `seed + algorithm_version 对应的 Lua 脚本副本 + config_hash 指向的配置快照`，离线执行得到与当年一致的卡牌序列，与 DB 记录比对，输出"一致/不一致"结论。**这是应对客诉、监管抽查、灰度对账的核心能力**（配置快照存 `pool_version` 表，永久保留，只增不改）。

**概率公示**：见 **4.5 节**（含合规要求与实现要点）。

### 2.6 关键调用时序图

```mermaid
sequenceDiagram
    autonumber
    participant C as Client(uni-app)
    participant G as APISIX网关
    participant D as DrawService(NestJS)
    participant FC as 两级缓存(lru-cache L1 + Redis L2)
    participant R as Redis Cluster
    participant MQ as Kafka
    participant CO as Consumer(apps/consumers)
    participant DB as MySQL
    participant J as BullMQ Job

    C->>G: POST /api/v1/draw/execute {poolId,times,requestId}
    G->>G: JWT验签 + 用户/IP/卡池三级限流
    G->>D: 转发(带 uid、traceId)
    D->>D: zod schema 校验(safeParse) + 风控 + 卡池时间窗校验
    D->>FC: configCache.get(poolId:version)
    alt L1(lru-cache)命中
        FC-->>D: PoolConfig(进程内, 0 网络开销)
    else L1未命中 → single-flight 收敛(同 key 只放 1 个请求穿透)
        FC->>R: GET pool:cfg:{poolId}
        R-->>FC: PoolConfig(JSON, 含版本/权重/保底规则)
        FC-->>D: PoolConfig(回填 L1，TTL 30s±抖动) + 其余等待者共享同一 Promise
    end
    D->>D: seed = crypto.randomBytes(8).readBigInt64BE()
    D->>R: drawScript(keys.length, ...keys, ...args)  // ioredis defineCommand，自动 EVALSHA
    activate R
    Note over R: 脚本内原子执行：<br/>1) SET idem NX → 已存在则返回 idem=1<br/>2) HGET cur 校验余额<br/>3) HINCRBY cur 扣费<br/>4) 循环 times 抽：xorshift32 随机 → 稀有度判定 →<br/>   保底推进(硬保/软保/UP大保/十连保底)<br/>   ★十连保底只在 i==10 的判定阶段作为约束生效，禁止事后改写(见 2.5.1)<br/>5) HSET pity 最终状态<br/>6) SET idem = PENDING|seed|algVer|configHash|pityBefore|raritySeq|upSeq|balance<br/>(限量层命中时写 pendingStock 标记，由第二段脚本扣库存，见 2.4)
    R-->>D: {pitySeq[], upSeq[], raritySeq[], balance, idem=0}
    deactivate R
    D->>D: 第二层：同稀有度内权重轮盘选卡(纯函数，无副作用 → 可前滚重算)
    D->>R: SETEX result:{uid}:{requestId} 600s (结果快照) + idem 置 DONE
    D->>MQ: producer.send() // 不 await 阻塞响应，失败进 outbox
    D-->>G: 200 {code:0,data{batchId,cards[],pity,currency}}
    G-->>C: 响应
    C->>C: 状态机 revealing → 逐张翻牌动画

    MQ->>CO: DrawCompletedEvent
    CO->>DB: batch insert draw_record(200行/批) + draw_batch
    CO->>DB: upsert user_card (ON DUPLICATE KEY UPDATE count=count+1)
    CO->>DB: upsert user_pity_state 快照
    CO->>DB: 更新 stats 计数
    Note over CO,DB: 失败重试3次 → 死信Topic → 告警 + 对账补偿

    Note over J: 崩溃补偿（2.3 第7点）：每10s 扫 ZSET idem:pending<br/>score < now-15s → 从 idem 值解析 seed/pity/稀有度序列<br/>→ 前滚重算选卡 → 写结果缓存 + 发Kafka + 置 DONE<br/>SLA：P99<20s，P99.9<60s，永不回滚扣费
```

### 2.7 缓存设计（配置多级缓存 + 灰度发布）

```
L1: lru-cache（进程内 LRU，TTL 30s ±20% 抖动，max 500 池）       ← 命中率 >99%，0 网络开销
    └ 前置：single-flight（自建，见下）——同一 key 并发未命中只放 1 个请求穿透
L2: Redis String  pool:cfg:{poolId}（无 TTL，靠主动失效）          ← 跨 Pod 共享
L3: MySQL  card_pool / pool_card_weight / guarantee_rule / pool_version
失效通道: Redis Pub/Sub  channel=cfg:invalidate  {poolId, newVersion}
          → 每个 Pod 订阅后清自己的 L1（**这是必须自建的，Node 没有开箱 backplane**）
```

> **Node 生态的现实**：没有现成框架"开箱即得"的二级缓存 + 击穿保护 + backplane 广播。`lru-cache` 只是纯粹的进程内 LRU，剩下三件事**必须自己写**。这不是缺陷，而是要把它们写成显式设计 —— 我们会在 `libs/cache` 里封装一个 `TwoLevelCache`，**这三件事缺一不可，缺了就是线上事故**：
>
> | 能力 | 不做的后果 | 自建实现要点 |
> |---|---|---|
> | **① single-flight 防击穿** | 配置发布瞬间 5000 QPS × 全 Pod 同时未命中 → Redis 与 DB 被瞬时打穿（缓存击穿） | 模块级 `Map<string, Promise<unknown>>` 做在途收敛：`if (inflight.has(key)) return inflight.get(key)`；`try/finally` 里 `inflight.delete(key)`（**finally 必须写，否则一次异常就把该 key 永久卡死**）；等待者共享同一个 Promise，不允许各自回源 |
> | **② backplane 二级失效** | 配置已发布，但某些 Pod 的 L1 还在用旧值 → 同一时刻不同用户抽卡规则不同（一致性事故） | 每个 Pod 订阅 `cfg:invalidate`；收到后 `lru.delete(poolId)`；**为防 Pub/Sub 消息丢失**（Redis 是至多一次投递），L1 TTL 必须保留（30s）作为兜底上限，不能设成永久 |
> | **③ fail-safe 降级** | Redis 抖动 → 缓存未命中 → 直接抛错 → 抽卡不可用 | L2 读取失败时**回落到过期的 L1 值**（lru-cache 支持 `allowStale` / 手动保留 stale 副本），并打点告警；只有 L1 从未有过该配置时才回源 DB |
>
> **验证要求**：`libs/cache` 必须有集成测试覆盖"1000 并发同时请求同一 key → 回源次数必须 = 1"，以及"L2 抛错 → 返回 stale 值且不抛错"。这两条不通过不允许合入。

| 关注点 | 方案 |
|---|---|
| 配置读取路径 | 抽卡热路径**只读 L1**，永不因配置未命中而回源 DB（穿透保护：自建 single-flight + 空值占位 60s，**不用 Redis 分布式锁**——单飞在本进程内即可完成收敛，跨进程的重复回源代价可接受且不会打穿 DB） |
| 变更不中断 | 版本化：新配置写入 `pool_version` 新行（`status=DRAFT → GRAY → ONLINE → OFFLINE`），**从不原地改**；`pool:cfg:{poolId}` 值内含版本号，原子 `SET` 切换 |
| 灰度发布 | `pool:gray:{poolId}` = `{version, ratio, salt}`；应用侧 `hash(userId+salt) % 100 < ratio` 决定用 `grayVersion` 还是 `stableVersion`，两级配置都缓存在 L1（key 含 version），互不影响 |
| 正在进行中的抽卡 | 一次抽卡脚本内只用 ARGV 里传入的同一份规则 → 天然不受发布影响 |
| 保底规则变更 | 允许"保底规则按卡池版本独立"，但**变更需后台二次确认 + 影响模拟**（后台提供"用新规则重放近 1000 条流水"的预览，展示出货率变化） |
| 缓存雪崩 | L1 TTL 加 ±20% 随机抖动；Redis key 不过期（配置类），靠主动失效 |
| 卡牌静态资源 | 卡面图走 CDN（版本化 URL `.../a1b2c3.webp`，可永久强缓存） |

### 2.8 存储设计（分库分表 + 冷热分离）

**取舍：按 `user_id` HASH 还是按月？**

| 维度 | 按 user_id HASH（推荐） | 按月分表 |
|---|---|---|
| 用户端历史查询（占 95%+） | **完美**：同一用户全部落在 1 张表，索引即局部 | 差：跨月查询需扫 N 张表 + 内存归并分页 |
| 运营后台时间范围查询 | 差：需扫全部 64 张表 | **好** |
| 数据清理/归档 | 中：按用户分段迁移 | **好**：直接 drop 月表 |
| 写入均匀度 | **好**：userId hash 均匀 | 差：大促月单表暴涨 |
| 扩容 | 中：需数据迁移（预分 64 表，2^n 预留） | 好：加表即可 |

**决策：`draw_record` 按 `user_id` HASH 分 64 表（8 库 × 8 表）**，理由：用户端体验是主路径，且分页在客户端是刚性需求。
**运营侧时间维度查询彻底拆走**：`es-sync-consumer` 通过 Kafka 双写 Elasticsearch（索引按月滚动 `draw_record_2026_03`），后台所有"某时段/某卡池/某用户"查询全部走 ES，**永不打 MySQL**。冷数据归档到 `draw_record_archive`（同构 64 表 + 对象存储 Parquet 备份）。

#### 2.8.1 ★ 分片实现方案选型（Node 生态的核心决策）

**问题**：Java 生态有 ShardingSphere 的客户端分片框架（在应用进程内改写路由），Node 生态**没有**等价成熟品。三条路：

| 候选 | 原理 | 热路径性能 | 可预测性 | 运维/复杂度 | 结论 |
|---|---|---|---|---|---|
| **(a) ShardingSphere-Proxy 独立进程** | 语言无关的代理，服务端用普通 MySQL 协议连它，SQL 由 Proxy 改写路由 | **中**：多一跳网络 + Proxy 自身要做 SQL 解析改写（每语句额外 ~0.5~1ms），且 Proxy 是整个系统的**新单点**（需独立高可用） | 差：SQL 改写黑盒，Explain 看到的是改写后的语句；出问题难定位 | **高**：多一套进程 + 一套配置 + 一套监控；且它是相对重量级的基础设施，需专人维护 | 淘汰（作为备选：若未来分片数扩到 256+ 且不想动业务代码） |
| **(b) 社区 ORM 扩展 / Prisma 中间层** | 用 ORM 的中间件或 `$extends` 做表名改写 | **差**：ORM 的查询构建、隐式事务、连接管理在热路径上有不可控开销（Prisma 尤其明显：额外 Rust 引擎进程 / WASM、查询编译缓存失效） | **差**：抽卡落库是"批量 INSERT + 幂等 UPSERT"，被 ORM 抽象层包一层后**生成的 SQL 不可预期**，压测调优只能靠猜 | 中：ORM 模型与分片规则耦合，改分片规则要动 schema | 淘汰（热路径）；**冷路径可用** |
| **(c) 应用层薄路由 + mysql2 手写 SQL + 表名后缀（推荐）** | 一个 20 行的纯函数 `route(userId) → {db, table}`，仓储层用 `mysql2/promise` 连接池 + 预编译语句，表名用白名单枚举拼接（**非法表名直接抛错，防注入**） | **优**：零额外抽象，SQL 完全手写可控，`EXPLAIN` 就是真实执行计划 | **优**：SQL 是什么就跑什么，压测数据可直接归因 | **低**：路由函数 + 仓储，代码量约 300 行，**M1 期即可压测验证** | **采用（热路径）** |

**★ 关键决策：冷热路径分开用不同方案**（不要一套 ORM 打天下）

| 路径 | 具体场景 | 方案 | 理由 |
|---|---|---|---|
| **热路径** | 抽卡落库（`draw_record`/`draw_batch` 批量 INSERT）、`user_card` upsert、pity 快照、余额对账 | **(c) 应用层薄路由 + `mysql2` 原生池 + 预编译语句** | 峰值 3 万行/s，必须对 SQL 与连接行为有 100% 掌控；批量写入用 `INSERT ... VALUES (...),(...)` 单语句 200 行，配合 `multipleStatements:false` |
| **冷路径** | 后台卡池/卡牌 CRUD、权重编辑、审计日志查询、用户管理 | **Prisma 或 Kysely**（任选其一，团队熟悉度优先），**只连不分片的库表** | 这些是低频、强类型的 CRUD，ORM 的类型安全与迁移工具收益远大于其开销；**且它们都不参与分片**，所以不会引入"ORM + 分片"的耦合复杂度 |
| **历史查询** | 用户端"我的抽卡历史"分页 | 薄路由 + `mysql2`（走从库连接池） | 需要游标分页的高效索引利用，手写 `WHERE user_id=? AND id<? ORDER BY id DESC LIMIT ?` 最直接 |
| **运营多维查询** | 后台流水检索 | **Elasticsearch**（不碰 MySQL） | 见上；架构上不提供 MySQL 跨片查询入口 |
| **迁移/DDL** | 建表、索引变更 | 手写 SQL 脚本 + `db-migrate` 风格工具（按 dbIndex 循环执行） | 64 张表的 DDL 必须脚本化幂等；ORM 迁移工具不支持"同一逻辑表 64 物理实例" |

> **薄路由实现要点（防坑）**：① 路由纯函数**必须单测**（`userId` 边界值、负数、UUID 字符串 hash、`2^53` 溢出）；② 表名拼接**必须白名单**（`db${n}` / `draw_record_${n}`，`n ∈ 0..63`，用枚举断言，绝不字符串拼接用户输入）；③ **跨分片查询在代码层禁止**——仓储层只暴露 `byUser(userId, ...)` 这类必然带分片键的方法，不提供"全表扫描"API，从接口设计上让错误用法写不出来；④ 每次分片扩容（64→128）需双写迁移 + 校验任务，方案在 M4 前补。

**其他表策略**

| 表 | 策略 | 理由 |
|---|---|---|
| `user_card` | 按 `user_id` HASH 分 32 表 | 单用户卡牌数有限（<2000），单表 32 分足够 |
| `user_pity_state` | **不分表**（小表，1 用户 × 池数 行） | 读写在 Redis，DB 只做快照存档 |
| `user_currency` | **不分表** | Redis 为准，DB 只做账本；日活 100 万 → 百万行级小表 |
| `card_pool` / `card` / `pool_card_weight` | **不分表**（配置域，量级 <10 万行） | 全量进缓存 |
| `draw_batch` | 与 `draw_record` 同分片键同分片数（**绑定分片**，保证同 batch 同库，可 JOIN） | 十连批次头 |
| `audit_log` / `config_publish_record` | 按月分表（管理侧操作量小，时间查询为主） | — |

**读从库**：历史分页、卡牌详情、图鉴列表 → 走**独立的只读连接池**（`mysql2` 建两个池：`pool:rw` / `pool:ro`，仓储方法显式选择，不靠注解魔法）；**Redis 状态类读永不落 DB**。
**延迟敏感性**：主从延迟容忍度 —— 抽卡后立刻查历史 → 用"客户端乐观插入 + 前端 2s 后刷新"消除感知，避免强制走主库。

### 2.9 限流、削峰、降级、熔断

| 层级 | 手段 | 参数（可热配） |
|---|---|---|
| CDN/网关 | IP 限流、连接数限制 | IP 60 QPS；单 IP 并发 50 |
| 网关 | 用户级令牌桶 | 单用户 10 QPS（远超人手动点击）；异常账号 1 QPS |
| 网关 | 卡池级全局限流（保护下游 + 公平性） | 按卡池配置，默认峰值 QPS × 1.2 |
| 应用 | 并发闸门（`p-limit` 或 `bottleneck`，抽卡链路独立于查询链路） | draw 并发上限 **200**（超出快速失败，不排队——抽卡用户不愿等）；查询链路独立限流 |
| 应用 | 熔断（`opossum`） | draw-service 依赖（Redis）错误率 > 30% 持续 10s → 熔断 5s，返回"系统繁忙，请稍后"（**绝不返回未扣费的成功**） |
| Redis | 慢脚本保护 | Lua 严格 ≤ 2ms；`lua-time-limit` 设 5s 仅作兜底告警；**同时监控 event loop lag（见 2.2）** |
| MySQL | 连接池保护 | `mysql2` 池：消费端 `connectionLimit: 20`/实例，`queueLimit: 100`，`connectTimeout: 5000`，`acquireTimeout` 设 500ms 快速失败；写入永远在消费批次内批量提交 |
| Kafka | 削峰 | 峰值 3 万条/s 事件由消费端按能力批量消费；积压超阈值（100 万条，消费组 `lag` 指标）→ 降级：`user_card` 更新合并为"按需重算"，优先保 `draw_record` 落库 |
| 大促预案 | 新卡池上线秒级峰值 | ① 上线前 1h 预热：配置预加载所有 Pod、Redis 库存分段建好、**连接池预热（建连 + 预编译语句缓存）**、`/warmup` 跑 1000 次空抽让 V8 完成 JIT 优化 ② 开池瞬间：网关该卡池队列化（令牌桶 3000/s 匀速放行）+ 前端"排队中"提示 ③ 弹性扩容：K8s HPA 按 QPS/CPU 扩 Pod（Node 扩副本而非扩核）④ 降级开关：关闭图鉴统计、关闭埋点、关闭非必要查询 |
| 降级分级 | S0/S1/S2 | S0 不可降级（抽卡、扣费、库存）；S1 可延迟（历史、图鉴）；S2 可关闭（埋点、推荐、公告） |

### 2.10 容量估算表

> ⚠️ 本节全部为**目标值**，本机未做压测验证。实测基准见 docs/perf-baseline.md（待补）。

**假设（已确认，见第 10 章 D2）**

| 参数 | 取值 | 说明 |
|---|---|---|
| DAU | 100 万 | 乐观目标；首版 10 万 |
| 人均日抽卡 | 20 抽 | 含免费/付费 |
| 日抽卡量（常态） | **2000 万抽** | 100万 × 20 |
| 峰值日抽卡量 | **3000 万抽** | 新卡池上线日 ×1.5 |
| 峰值 QPS（请求） | **5000** | 大促 15 分钟集中 5% 日量并再乘 3 倍瞬时系数 |
| 单请求平均抽数 | 6 抽 | 60% 十连 + 40% 单抽 → 0.6×10+0.4×1=6.4 |
| 峰值抽卡速率 | **~3 万抽/s** | 5000 × 6 |

**资源估算**

| 资源 | 估算过程 | 结论（生产配置） | 线性扩容方式 |
|---|---|---|---|
| **Redis 操作** | 每请求 1 次脚本（ioredis `defineCommand` 自动 EVALSHA 复用，仅首次 EVAL）+ 1 次 SETEX 结果缓存 + 配置 GET(miss 时) ≈ 3 次网络往返 | 5000 QPS × 3 = **1.5 万 RTT/s** | ioredis 单连接多路复用 + 批量场景 `pipeline()`，可再降 40% |
| **Redis CPU** | 单 Lua ≈ 70μs（十连为主）→ 5000 × 70μs = 0.35 核 | **3 主 3 从**（每主 ≈12% CPU，留 8 倍余量）；HA 同城双活哨兵 | 加主分片（Cluster resharding），50 分片以内线性 |
| **Redis 内存** | 保底状态 100万 × 3 池 × 200B ≈ 600MB；幂等键 5000×1800s×300B ≈ 2.7GB；配置 <50MB；结果缓存 5000×600s×4KB ≈ **12GB（最大项）** | **32GB × 3 主**（含 1.5 倍冗余） | 分段扩容；结果缓存可缩短 TTL 至 5min |
| **MySQL 写入 TPS** | 峰值 3 万行/s（draw_record）+ 5 千行/s（user_card upsert） | **8 库 × 8 表 = 64 分片**，单库 ≈ 4400 行/s（`mysql2` 批量 200 行/语句 → 22 语句/s，极轻） | 64 → 128 分片（预留 2^n），**薄路由映射表同步扩**，双写迁移 |
| **MySQL 存储** | 单行 ~600B × 2000 万/日 ≈ **12GB/日** 热数据；保留 90 天 ≈ **1.1TB** | 热库 1.5TB SSD（8 库 × 200GB）；归档 OSS 增量 ~4TB/年 | 缩短热保留期 / 加库 |
| **单表行数** | 90 天 × 2000 万 ÷ 64 = **2800 万行/表** | 健康（B+ 树深度 3），索引可控 | 保持恒定（靠归档） |
| **带宽（API 出向）** | 响应平均 4KB（十连含 10 个卡面 URL）→ 5000 × 4KB = 20MB/s；Brotli 后 ≈ 1.2KB → 6MB/s | **原始 160Mbps / 压缩后 ~50Mbps**，网关 2 台各 1Gbps（双活）；卡面图走 CDN 不计入 | 加网关节点 + SLB |
| **应用 Pod（★改）** | ① 裸单抽基准（响应 ~1KB、纯 Redis 往返）：Node 1 vCPU ≈ **1500~2500 QPS/Pod**<br>② **实际混合负载**（60% 十连 + 40% 单抽 → 6 抽/请求、响应 4~6KB、含选卡与序列化）：**≈450~600 QPS/Pod @ P99<150ms**<br>③ 5000 QPS ÷ 500 ≈ 10 个工作副本 + 2~4 冗余 | **draw-service 12~14 Pod**（每 Pod `1 vCPU / 1Gi`，`--max-old-space-size=768`）；API(查询) 4 Pod；consumers 4 Pod | K8s HPA：目标 450 QPS/副本，min 8 / max 30；**Node 扩副本不扩核**（见 2.2） |
| **MQ（★改 Kafka）** | 5000 消息/s（批量消息，每消息含 ≤10 条流水）；峰值 3 万行/s | **Kafka 3 Broker**（每 Broker 4 vCPU/8Gi/SSD 500GB），Topic `draw.completed` **16 分区、副本因子 2**，消费组 4 实例 | 加分区（≤Broker×磁盘上限）+ 加消费者（消费者数 ≤ 分区数） |
| **DB 连接** | 消费端 20 连接/实例 × 8 实例 = 160 | 远低于单库 800 上限 | 加实例 |

> **为什么比 C#/Java 多线程方案多 2~4 个副本（8~12 → 12~14）**：不是拍脑袋，而是三条结构性原因 —— ① **Node 单进程只吃一个核**，C#/Java 单 Pod 可用多核吞吐，Node 只能靠"加副本"换吞吐，单 Pod 单位成本更高；② 十连响应组装（选卡 + 4~6KB JSON 序列化）在 Node 上是**同步 CPU 工作**，直接占事件循环，是吞吐瓶颈；③ 为保证 P99 而不让 event loop 打满，CPU 利用率必须压在 ~60% 以下（Node 上没有线程池可以缓冲排队）。**代价是副本数，收益是前后端同语言、`packages/shared` 的 zod 契约与类型 100% 复用、开发迭代速度。**

**扩容量级路线**：10 万 QPS 量级时 → Redis 扩至 12 主、MySQL 扩至 128 分片、draw-service 按 450 QPS/Pod 线性扩至 **~220 Pod**（此时必须引入 Redis 本地多级 + 热 key 探测 + 进程内 pity 状态预取，单靠加副本不再经济）。**架构无需改动，仅加节点**。

### 2.11 压测指标与验收口径

> ⚠️ 本节全部为**目标值**，本机未做压测验证。实测基准见 docs/perf-baseline.md（待补）。

| 指标 | 目标值 | 测量方式 |
|---|---|---|
| 单抽 P99 延迟 | **< 150ms** | k6 压测，服务端埋点（不含网络） |
| 十连 P99 延迟 | **< 250ms** | 同上 |
| 峰值吞吐 | 5000 QPS 持续 15 分钟，无错误率上升 | k6 constant-arrival-rate |
| **单 Pod 极限吞吐** | 混合负载下 ≥ **450 QPS/Pod @ P99<150ms**（低于此值不允许减少副本数） | **autocannon**（开 10 连接、pipelining 1，`--latency` 输出分位）；每轮压测前 `/warmup` 预热 |
| **★ event loop lag** | **P99 < 50ms（告警线）/ < 200ms（事故线）**；压测全程不得触发告警 | `perf_hooks.monitorEventLoopDelay` 暴露为 Prometheus histogram；autocannon 压测时同窗口采样 |
| 错误率 | **< 0.01%**（含超时） | 网关 + 应用指标 |
| **一致性校验 1：余额** | `Σ(扣费流水) + 期末余额 = 期初余额`，误差 **0** | 对账任务 |
| **一致性校验 2：保底** | 抽 N 次后 `cnt` 与流水回放完全一致 | 回放校验脚本 |
| **一致性校验 3：库存** | `Σ各段余量 + 已发放 = 总库存`，**零超卖** | job 校验 + 断言 |
| **一致性校验 4：概率** | 大样本（≥100 万抽）实测出货率与公示概率偏差 < 5%（卡方检验 p>0.05） | 离线统计脚本 |
| **一致性校验 5：幂等** | 同一 requestId 重放 100 次 → 仅 1 次扣费、1 次发卡 | 专项压测脚本 |
| **一致性校验 6：崩溃补偿** | 压测中随机 kill 30% 抽卡 Pod → 100% 最终一致、无重复扣费、无丢失发卡 | 混沌脚本（`kubectl delete pod` + 事后全量对账） |
| 回放一致率 | 抽样 1 万条流水重放，一致率 **100%** | 重放器 |
| 稳定性 | 24 小时持续 500 QPS 压测，内存无泄漏（Pod RSS 波动 < 10%，**heapUsed 无单调上升**） | 长稳压测 + `--inspect` heap snapshot 对比 |

> **压测纪律**：以上 6 项一致性校验 + event loop lag 必须作为压测的**硬验收门禁**，不通过不得上线。压测脚本纳入 `scripts/autocannon/`（单接口基准）与 `scripts/k6/`（全链路场景），CI 每日跑 10 分钟轻量版。

---

## 3. C. 数据模型

### 3.1 命名与通用规范

- 表名/字段名：`snake_case`；主键统一 `id BIGINT UNSIGNED AUTO_INCREMENT`（或雪花 ID，按分片场景）
- 时间：`DATETIME(3)`，统一 UTC 存储，展示层转时区；所有表带 `created_at` `updated_at`
- 金额/概率：**概率用万分比整数**（`10000 = 100%`），避免浮点误差；金额用 `BIGINT`（最小货币单位）
- 软删除：`deleted_at DATETIME NULL`（配置域需要）；流水表**只增不删不改**
- 字符集：`utf8mb4` / `utf8mb4_0900_ai_ci`
- 所有配置表带 `version`，配置变更走"新增版本行"而非 UPDATE

### 3.2 配置域（不分表）

**`card_pool` 卡池**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT UNSIGNED PK | PK | 卡池 ID |
| code | VARCHAR(64) | UNIQUE | 业务编码（如 `POOL_SSR_2026_03`） |
| name | VARCHAR(128) | | 卡池名 |
| type | TINYINT | | 1 常驻 / 2 限定 / 3 新手 / 4 活动（原型另有"预告/已结束"两种展示态，**由 `pool_schedule` 时间窗派生，不占 type 枚举**，见下） |
| cover_url | VARCHAR(512) | | 封面 |
| banner_url | VARCHAR(512) | | 详情横幅 |
| cost_type | TINYINT | | 1 钻石 / 2 抽卡券（**实际扣减优先级由服务端固定为 免费 > 抽卡券 > 钻石**，见 4.6） |
| cost_single | INT | | 单抽消耗（原型：160 钻 / 1 券） |
| cost_ten | INT | | 十连消耗（原型：1600 钻 / 10 券，无折扣） |
| pity_share_group | VARCHAR(32) | IDX | **保底共享组**（同组卡池共享保底计数；NULL=独立）。原型取值示例：`limited_s1`（限定跨池共享）、`permanent`（常驻独立）、`beginner`（新手独立） |
| guarantee_rule_id | BIGINT | IDX | 关联保底规则 |
| daily_limit | INT | | 每用户每日抽卡上限（0=不限，如限定池 `dailyLimit=0`） |
| **total_limit** | **INT** | | **★ 每用户总抽数上限（0=不限）**。新手池 = **50**；用尽后卡池进入 `CLOSED` 终态（不可再抽、可从列表隐藏）。语义与"每日上限"完全不同，二者可并存 |
| **has_free** | **TINYINT** | | **★ 是否提供每自然日 1 次免费单抽**（原型 `hasFree`）；免费额度按 `Asia/Shanghai` 自然日重置，计数落 `user_daily_counter` |
| **rule_version** | **VARCHAR(32)** | IDX | **★ 公示规则版本号**，形如 `RULE-2026-11-01-v1.2`；与 `guarantee_rule.version` 联动，公示页与流水均引用该字符串（用户可读、可核对） |

| status | TINYINT | IDX | 0 草稿 1 灰度 2 上线 3 下线 4 归档 |
| current_version | INT | | 当前生效配置版本号 |
| sort_weight | INT | | 列表排序 |
| created_at / updated_at / deleted_at | DATETIME(3) | | |

**`pool_schedule` 排期（时间窗口）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| pool_id | BIGINT | IDX(pool_id, start_at) | 卡池 |
| start_at | DATETIME(3) | IDX | 开池时间 |
| end_at | DATETIME(3) | IDX | 关池时间 |
| timezone | VARCHAR(32) | | 展示时区，默认 Asia/Shanghai |
| is_visible_before | TINYINT | | 开池前是否可见（预告） |

> 时间窗判定**在应用层用 L1 缓存中的 `startAt/endAt` 判断**，不查 DB；`apps/jobs` 每分钟扫描排期变更并向 `cfg:invalidate` 推送（各 Pod 清 L1）。
>
> **卡池展示态派生规则（对齐原型 5 种状态）**：`start_at > now` → **预告（upcoming，可预览不可抽）**；`start_at ≤ now < end_at` 且 `status=2` → **在售（on）**；`end_at ≤ now` → **已结束（ended，只读，保底进度已继承）**；`total_limit` 用尽 → **已关闭（closed）**。四种派生态**不入库**，避免"状态机与时间窗不一致"这类经典脏数据。

**`card` 卡牌**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| code | VARCHAR(64) | UNIQUE | 卡牌编码 |
| name | VARCHAR(128) | IDX | |
| title | VARCHAR(128) | | **★ 称号/副标题**（原型 `title`，如"深渊回响"，展示在卡面下方） |
| rarity | TINYINT | IDX | 3 R / 4 SR / 5 SSR（对齐原型：仅这三档；N/UR 为扩展位，首版不使用） |
| **series** | **VARCHAR(32)** | IDX | **★ 系列**（原型 `series`，如"星海"/"深渊"；图鉴分组与筛选维度） |
| **attr** | **VARCHAR(32)** | IDX | **★ 属性**（原型 `attr`，如"炎"/"霜"/"镜面"；筛选维度） |
| **color** | **VARCHAR(16)** | | **★ 主色（HEX）**。卡面**不是纯图片**，而是 `style + color` 驱动的程序化渲染（见下），因此颜色是数据而非设计稿 |
| **style** | **VARCHAR(24)** | IDX | **★ 卡面样式枚举**：`silver / bronze / gold / sea / god / goddess / hades`（对应原型 7 种卡面模板，决定纹样/边框/光效） |
| **tagline** | **VARCHAR(64)** | | **★ 卡面标语**（原型 `tagline`，结果页逐张翻牌时展示，增强稀有度仪式感） |
| element / faction | VARCHAR(32) | IDX | 属性/阵营（与 `attr` 并存时以 `attr` 为准，保留扩展位） |
| series_id | BIGINT | IDX | 系列表 ID（若后续把 `series` 抽成独立表） |
| thumb_url / image_url / spine_url | VARCHAR(512) | | 缩略图/立绘/骨骼动画（首版卡面由 `style+color` 渲染，`image_url` 可为空） |
| rarity_effect | TINYINT | | 表现等级（决定动画时长/光效：SSR 900ms / SR 550ms / R 320ms，对齐原型） |
| description | TEXT | | 卡牌描述 |
| is_limited | TINYINT | IDX | 是否限量卡 |
| total_stock | INT | | 限量总库存（is_limited=1 时有效） |
| duplicate_to_currency | INT | | 重复卡转化的货币量（**首版以 `card_convert_log` 的稀有度梯度为准，见 3.3**） |
| status | TINYINT | IDX | 0 下架 1 上架 |
| created_at / updated_at | DATETIME(3) | | |

> **`style + color` 而非纯图片的架构含义**：原型用 7 种 `style` 模板 + `color` 生成卡面，好处是**零素材成本、任意新增卡牌**。代价是**卡面渲染必须三端一致**——因此 `CardFace` 组件（`packages/ui/business/CardFace.vue`）是**纯 CSS/SVG 渲染**（禁 canvas 绘制文字以免三端字体差异），`style` 决定模板 class、`color` 通过 CSS 变量注入（`--card-main`），并在 `packages/design-tokens/dist/card-styles.css` 中集中定义 7 套模板。**卡面渲染逻辑不许写在页面里**。


**`pool_card_weight` 卡池-卡牌权重（含 UP 标记）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| pool_id | BIGINT | UNIQUE(pool_id, card_id, version) | |
| card_id | BIGINT | IDX | |
| version | INT | IDX | 配置版本（与 `pool_version.version` 对应） |
| rarity | TINYINT | | 冗余，加速按稀有度取卡 |
| weight | INT | | **层内权重**（同稀有度内按此轮盘） |
| is_up | TINYINT | IDX | 是否 UP 卡（大保底目标） |
| up_group | VARCHAR(32) | | UP 分组（多 UP 共享大保底时同组） |
| stock_segment_count | TINYINT | | 限量卡分段数（默认 64） |
| status | TINYINT | | 上/下架 |

> **两层权重的分工**：稀有度层间权重在 `guarantee_rule.rarity_weight_json`；同稀有度卡牌间权重在 `pool_card_weight.weight`。

**`guarantee_rule` 保底规则（JSON 化，可配置）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| code | VARCHAR(64) | UNIQUE | 规则编码 |
| name | VARCHAR(128) | | |
| rarity_weight_json | JSON | | 稀有度基础权重，如 `{"1":5000,"2":3500,"3":1200,"4":290,"5":10}`（万分比） |
| soft_pity_json | JSON | | 软保底：`{"rarity":4,"startAt":74,"stepPerDraw":600,"maxWeight":10000}`（第 74 抽起每抽 +6%） |
| hard_pity_json | JSON | | 硬保底：`{"rarity":4,"atDraw":90}` |
| up_guarantee_json | JSON | | 大保底：`{"enabled":true,"upRarity":4,"afterMissCount":1}`（歪 1 次后必中 UP） |
| ten_pull_rule_json | JSON | | **≥SR 间隔保底（跨抽口径，v1.4 勘误）**：`{"srInterval":10,"minRarity":4}` —— 语义是"**每 10 抽必出 ≥SR，单抽与十连统一口径**"，不是"十连专属"。十连的第 10 抽只是"计数恰好走到 10"的自然结果。**建议字段名改为 `sr_interval_json`**（旧名保留兼容），见 4.1 |
| cross_pool_inherit | TINYINT | | 跨池计数继承：0 不继承 / 1 同组继承 / 2 全部继承 |
| version | INT | IDX | 规则版本（改动必须升版，历史流水引用旧版） |
| status | TINYINT | | 0 草稿 1 生效 2 停用 |

> **JSON 化 vs 独立字段的取舍**：保底形态迭代极快（今天是软+硬+UP，明天可能加"定轨"）。用 JSON 可让运营后台在**不发布代码**的情况下调整规则；代价是校验复杂度上升 —— 由 `packages/shared/validate/guaranteeRule.ts` 与后端共用同一份 JSON Schema 校验，并在后台提供"模拟重放"预览。**算法版本号 `algorithm_version` 绑定"JSON Schema 结构版本"，结构变更才需发版。**

**`pool_version` 配置快照（只增不改，审计基石）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| pool_id | BIGINT | UNIQUE(pool_id, version) | |
| version | INT | | 版本号 |
| snapshot_json | JSON | | **完整配置快照**（卡池 + 卡牌列表 + 权重 + 保底规则 + 排期） |
| config_hash | CHAR(64) | IDX | 快照 SHA-256，流水中引用 |
| publish_status | TINYINT | | 0 草稿 1 灰度 2 上线 3 下线 |
| gray_ratio | TINYINT | | 灰度比例 0~100 |
| published_by | BIGINT | | 操作人 |
| published_at | DATETIME(3) | IDX | |

**`card_pool_stock` 限量库存账本**

| 字段 | 类型 | 说明 |
|---|---|---|
| pool_id / card_id | BIGINT | UK(pool_id, card_id) |
| total_stock | INT | 总量 |
| granted_count | INT | 已发放（MQ 消费者累加，幂等） |
| remaining_count | INT | 剩余（job 从 Redis 回写） |
| updated_at | DATETIME(3) | |

### 3.3 用户域（分表）

**`user_currency` 货币（不分表）—— ★ v1.3 由"双币种"扩为"三币种"**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| user_id | BIGINT PK | PK | |
| **diamond_balance** | BIGINT | | **钻石**：可直接抽卡（原 `gem_balance` 重命名，语义更准）。原型初值 **12800** |
| **ticket_balance** | BIGINT | | **抽卡券**：抽卡时**优先于钻石**扣减。原型初值 **12** |
| **dust_balance** | BIGINT | | **★ 星尘**：**只能用于兑换商店**，不能抽卡、不能兑回钻石。原型初值 **35** |
| free_today | TINYINT | | 今日免费单抽剩余次数（0/1，与 `user_daily_counter` 冗余但读路径免 JOIN） |
| frozen_amount | BIGINT | | 冻结额度（预留，当前 0） |
| version | BIGINT | | 乐观锁版本（对账用） |
| updated_at | DATETIME(3) | | |

> **三币种的语义边界（必须写进 PRD 与公示页，不可含糊）**

| 币种 | 能否抽卡 | 扣除优先级 | 能否购买 | 来源 | 备注 |
|---|---|---|---|---|---|
| **免费次数**（`free_today`） | ✅ | **① 最高** | ❌ | 每日自然日重置 / 卡池 `has_free` | 不落货币余额，落 `user_daily_counter` |
| **抽卡券**（`ticket_balance`） | ✅ | **② 其次** | ❌ | 任务奖励 / 商店兑换 / 活动 | 原型的默认"手上有的券" |
| **钻石**（`diamond_balance`） | ✅ | **③ 最后** | ❌ | 任务奖励 / 初始赠送 / 重复卡转化 | 首版不充值（D4），仅运营发放 |
| **星尘**（`dust_balance`） | ❌ **禁止** | — | ✅ 兑换商店 | **重复卡转化的主要产出** | 单一用途，形成"抽卡 → 重复 → 星尘 → 兑换券"的经济闭环 |

> **扣减优先级是固定算法，不是"看哪个够"**：`free > ticket > diamond`（对齐原型 `js/app.js:124-126`）。十连（10 抽）时若 `free + ticket < 10`，剩余部分**整体走钻石**（不做"6 张券 + 4 抽钻石"的混合扣减，避免流水口径与用户预期混乱）；若 `ticket=6` 而 `diamond` 不足 4 抽，则**直接报 `30003/30004` 不足，不部分扣减**。这条写进 4.6 的前置校验。

`user_currency_log`（货币流水，按月分表）：`id, user_id, currency(1 钻/2 券/3 星尘), biz_type(抽卡/兑换/转化/任务/补偿/赠送), change_amount, balance_after, ref_id(request_id 或 order_id), remark, created_at`
> **货币流水是"用户可查账"的能力**（对应原型「钱包 → 货币流水」页），因此 `biz_type` 必须可翻译成中文文案（文案表在 `shared/constants/currencyBizType.ts`），且**必须能反查到源头单据**（`ref_id`）。

**`user_settings` 用户偏好（不分表）**

| 字段 | 类型 | 说明 |
|---|---|---|
| user_id | BIGINT PK | |
| theme | VARCHAR(24) | **★ 主题 id**（默认 `goldcloth`）；登录后以服务端为准，见 1.6.1 |
| reduce_motion / vibration / skip_default / sound | TINYINT | 减少动效 / 震动 / 默认跳过演出 / 音效（均对齐原型设置项） |
| weak_net_sim | TINYINT | **弱网模拟开关（仅测试环境生效）**：用于演示"补单/回查"链路，生产环境强制忽略 |
| updated_at | DATETIME(3) | |


**`user_pity_state` 保底状态（不分表，Redis 为准，此表为快照）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | UK(user_id, pity_group) | |
| user_id | BIGINT | IDX | |
| pity_group | VARCHAR(32) | | **保底分组** = `card_pool.pity_share_group`（同组共享计数） |
| total_draw_count | INT | | 该组累计抽数 |
| **used_count** | **INT** | | **★ 该用户在该卡池的累计已抽次数**（对齐 `card_pool.total_limit`；新手池达到 50 → 卡池对本用户 `CLOSED`）。与 `since_last_ssr` 同 hash 同脚本 `HINCRBY`，保证并发不破限 |
| since_last_ssr | INT | | 距上次 SSR 抽数（硬保底计数，核心） |
| **since_last_sr_above** | **INT NOT NULL DEFAULT 0** | | **★ 距上次 ≥SR 的抽数**：每 `sr_interval` 抽**必出 ≥SR**（**单抽与十连统一口径**，跨抽累计；不是"十连专属"）。落地字段名 `sinceLastSrAbove`，阈值 `rule.srInterval`（默认 10）。见 4.1 / 2.5.1 |
| since_last_ur | INT | | 距上次 UR 抽数 |
| soft_pity_counter | INT | | 软保底爬升计数 |
| up_miss_count | INT | | UP 歪的次数（大保底计数） |
| last_ssr_card_id | BIGINT | | 上次出的 SSR（审计用） |
| algorithm_version | VARCHAR(32) | | 状态口径版本 |
| updated_at | DATETIME(3) | | |

**`user_card` 已获得卡牌（按 user_id HASH 分 32 表）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | UK(user_id, card_id) | **唯一键保证 upsert 幂等** |
| user_id | BIGINT | UK / IDX(user_id, rarity) | |
| card_id | BIGINT | IDX | |
| count | INT | | 拥有数量（重复卡 +1） |
| first_obtained_at | DATETIME(3) | | 首次获得（"新卡"标记依据） |
| last_obtained_at | DATETIME(3) | IDX | 排序用 |
| is_new | TINYINT | | 未查看过 =1（进详情后置 0） |
| source_pool_id | BIGINT | | 首次来源卡池 |
| converted_amount | BIGINT | | 累计转化获得货币（重复卡转化后 count 减少） |

**`draw_batch` 十连批次（与 draw_record 同分片键同分片数）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK(batch_id) | 雪花 ID，直接返回客户端 |
| user_id | BIGINT | IDX(user_id, created_at) | 分片键 |
| pool_id | BIGINT | | |
| pool_version | INT | | 配置版本快照 |
| algorithm_version | VARCHAR(32) | | 算法版本 |
| times | TINYINT | | 1 或 10 |
| seed | BIGINT | | 随机种子 |
| request_id | VARCHAR(64) | UK(user_id, request_id) | 幂等键 |
| cost_type / cost_amount | TINYINT / INT | | 消耗 |
| pity_snapshot | JSON | | 抽卡前保底快照 |
| rarity_summary | VARCHAR(128) | | 如 `SSR:1,SR:2,R:7`（列表页免 JOIN） |
| created_at | DATETIME(3) | IDX(created_at) | |

**`draw_record` 单抽流水（按 user_id HASH 分 64 表，只增）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | 雪花 ID |
| user_id | BIGINT | **分片键** IDX(user_id, created_at DESC) | |
| batch_id | BIGINT | IDX(batch_id) | |
| seq | TINYINT | | 批次内序号 1~10（决定动画顺序） |
| pool_id | BIGINT | IDX(user_id, pool_id, created_at) | |
| card_id | BIGINT | IDX | |
| rarity | TINYINT | | 冗余，免 JOIN |
| is_up | TINYINT | | 是否 UP 卡 |
| is_new | TINYINT | | 是否首次获得 |
| is_pity_triggered | TINYINT | | 是否保底触发 |
| pity_type | TINYINT | | 0 无 1 软保 2 硬保 3 大保底 4 十连保底 |
| draw_index | INT | | 该用户该组第几抽（回放校验用） |
| **seed** | BIGINT | | ★ 可复现 |
| **algorithm_version** | VARCHAR(32) | | ★ |
| **pity_snapshot** | JSON | | ★ 抽卡前状态 |
| pool_version / config_hash | INT / CHAR(64) | | ★ 配置快照引用 |
| created_at | DATETIME(3) | IDX(created_at) | |

> **分表键选择**：`user_id` 为分片键 → `(user_id, created_at)` 复合索引支撑"我的历史分页"；`(user_id, pool_id, created_at)` 支撑"按卡池筛选"。**禁止**在流水表上做"按卡池全量统计"这类查询，全部走 ES。

### 3.4 ★ 资源域、任务域与内容域（v1.3 新增）

> **为什么这一节是"新增"**：v1.2 的数据模型只有"卡池 / 卡牌 / 保底 / 流水 / 货币"五个域，能把抽卡跑通；但原型有 **29 个页面**，其中「背包 / 重复转化 / 兑换商店 / 钱包 / 货币流水 / 任务 / 券包 / 公告 / 公告详情」这 9 个页面**没有对应的存储结构**（v1.2 全文 `星尘`/`dust`/`task`/`shop` 出现次数为 **0**）。补充这一节，数据模型才与页面清单闭环。
>
> **编号方式**：为避免打乱 v1.2 的交叉引用，本节取号 **3.4**，原 3.4/3.5/3.6 顺延为 **3.5/3.6/3.7**。

#### 3.4.1 `card_convert_log` 重复卡转化流水（按月分表）

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | 雪花 ID |
| user_id | BIGINT | **分片键** IDX(user_id, created_at) | |
| card_id | BIGINT | IDX | 被转化的卡 |
| rarity | TINYINT | | 冗余：3/4/5 |
| count | INT | | 本次转化张数 |
| diamond_gain | INT | | 获得钻石 |
| dust_gain | INT | | 获得星尘 |
| balance_after_json | JSON | | 转化后 `{diamond,ticket,dust}` 快照（对账用） |
| request_id | VARCHAR(64) | **UK(user_id, request_id, card_id)** | **★ 幂等键**：一次转化请求可含多张卡，故唯一键必须带 `card_id`，防止"同请求内同一张卡被重复结算" |
| created_at | DATETIME(3) | IDX | |

**转化收益梯度（对齐原型 `CONVERT`，配置化，不写死在代码里）**

| 稀有度 | 钻石 | 星尘 | 说明 |
|---|---|---|---|
| 5（SSR） | **88** | **20** | 主要星尘来源 |
| 4（SR） | **16** | **5** | |
| 3（R） | **4** | **1** | |
| 首次获得（`isNew`） | 0 | 0 | **新卡不可转化**（原型 `convertOf()`：`isNew=true` 时收益为 0），UI 置灰按钮 |

> **硬约束**：转化按"**这张卡的第 N 张之后的重复张**"计算，转化会使 `user_card.count` 减少；`user_card.count` 为 1 时不允许转化（否则用户把唯一一张卡转掉，图鉴会"变黑"，这是客诉高发点）。接口层返回 `30009 卡牌数量不足`。

#### 3.4.2 任务域：`task_def` / `task_progress` / `task_claim`

**`task_def` 任务定义（配置，不分表）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | 对齐原型 id（t1~t6） |
| code | VARCHAR(64) | UNIQUE | 业务编码 |
| group_name | VARCHAR(16) | IDX | **`每日` / `成长`**（原型仅这两组；分组决定重置周期） |
| name / desc | VARCHAR(128) / VARCHAR(255) | | 任务名与说明 |
| reward_type | TINYINT | | 1 抽卡券 / 2 星尘 / 3 钻石 |
| reward_amount | INT | | 奖励数量 |
| **trigger_type** | TINYINT | | **完成条件类型**：1 手动领取（`claim`）/ 2 访问某页（`goto-*`）/ 3 完成一次十连 / 4 图鉴拥有数达阈值 |
| target_value | INT | | 条件阈值（如"拥有 10 张卡"→10；访问类为 1） |
| action | VARCHAR(24) | | **原型按钮行为**：`claim` / `goto-home` / `goto-odds` / `goto-gallery` / `goto-history`（未完成时按钮是"去完成"，已完成才是"领取"） |
| reset_cycle | TINYINT | | 1 每日（自然日 `Asia/Shanghai`）/ 0 永久（成长类） |
| sort_weight / enabled | INT / TINYINT | | 排序 / 启停 |

**`task_progress` 用户任务进度（按 user_id HASH 分 32 表）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | **UK(user_id, task_def_id, period_key)** | |
| user_id | BIGINT | 分片键 | |
| task_def_id | BIGINT | IDX | |
| **period_key** | VARCHAR(16) | | **★ 周期键**：每日任务 = `20261113`（`Asia/Shanghai` 自然日）；成长任务 = `EVER` |
| progress / target | INT | | 当前进度 / 目标 |
| completed_at | DATETIME(3) | | 达成时间（`NULL` = 未完成） |
| claimed_at | DATETIME(3) | | 领取时间（`NULL` = 未领取） |
| updated_at | DATETIME(3) | | |

> **每日重置的正确做法**：**不做批量 `UPDATE` 清零**（百万用户会锁表）。改为"`period_key` 换日即视为新记录"——读任务列表时用 `today()` 拼 `period_key` 查询，查不到就是 0 进度。旧记录按 TTL 归档（保留 90 天用于客诉）。这与原型的 `freeDate !== today()` 判定逻辑一致，但**由服务端计算日期，不信任客户端时间**。

**`task_claim` 领取流水（按月分表，幂等基石）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| user_id | BIGINT | IDX(user_id, created_at) | |
| task_def_id | BIGINT | | |
| period_key | VARCHAR(16) | **UK(user_id, task_def_id, period_key)** | **★ 幂等的唯一真相**：同一任务同一周期只能领一次，靠唯一键物理保证（MQ 重投、用户连点、多端并发都安全） |
| reward_type / reward_amount | TINYINT / INT | | **奖励快照**（即使 `task_def` 后续改数值，历史可查当时发了什么） |
| request_id | VARCHAR(64) | | 客户端幂等键（另一层） |
| created_at | DATETIME(3) | | |

#### 3.4.3 商店域：`shop_item` / `shop_order`

**`shop_item` 商品（配置，不分表）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| code | VARCHAR(64) | UNIQUE | |
| name / desc | VARCHAR(128) / VARCHAR(255) | | |
| type | TINYINT | IDX | 1 抽卡券 / 2 徽章（badge）/ 3 自选卡（selector）/ 4 头像框皮肤（skin） |
| amount | INT | | 一次兑换发放的内容数量（如 1 张券） |
| **price_dust** | INT | | **★ 售价，单位星尘**（首版唯一计价币种；不接受钻石） |
| **stock_type** | TINYINT | | **对齐原型 `stock` 三态**：1 **不限**（`不限`）/ 2 **每账号限 N**（`每账号 1`）/ 3 **未开放**（`未开放`，展示但按钮置灰） |
| per_user_limit | INT | | `stock_type=2` 时的 N |
| enabled | TINYINT | IDX | 上/下架（与 `stock_type=3` 区别：后者是"运营占位展示"） |
| sort_weight | INT | | |

> 原型 5 个商品即首版配置：抽卡券×1、徽章×3、自选卡（未开放）、头像框皮肤（每账号 1）等，具体数值由 PRD 落库，架构不关心内容只关心结构。

**`shop_order` 兑换订单（按 user_id HASH 分 32 表）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| order_no | VARCHAR(32) | UNIQUE | 业务单号（客服用） |
| user_id | BIGINT | 分片键 IDX | |
| item_id | BIGINT | | |
| quantity | INT | | |
| price_dust_total | INT | | 总价**快照**（下单时的价格，防运营改价影响历史） |
| status | TINYINT | | 1 已创建 2 已发放 3 失败已退款 |
| request_id | VARCHAR(64) | **UK(user_id, request_id)** | **★ 幂等**：防重复扣星尘、重复发货 |
| created_at / delivered_at | DATETIME(3) | | |

> **扣星尘 + 发货必须在同一事务语义内**：先 `UPDATE user_currency SET dust_balance = dust_balance - ? WHERE user_id=? AND dust_balance>=?`（影响行数 0 → 余额不足，不扣），再插 `shop_order`，再插 `user_item`。**三者同库同分片**，可用本地事务（与抽卡不同，商店 QPS 低，允许走 DB 事务）。失败则订单置 3 并回补。

**`user_item` 用户道具（背包 / 券包，按 user_id HASH 分 32 表）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | **UK(user_id, item_type, item_ref_id)** | |
| user_id | BIGINT | 分片键 | |
| item_type | TINYINT | IDX | 1 抽卡券 / 2 徽章 / 3 自选卡 / 4 头像框 / 5 券包（临时券） |
| item_ref_id | BIGINT | | 指向 `shop_item` 或券模板 |
| count | INT | | 持有数量 |
| expire_at | DATETIME(3) | IDX | 过期时间（`NULL` = 永久）**「券包」页按此倒序排列** |
| obtained_from | VARCHAR(32) | | 来源（task/shop/activity） |
| created_at / updated_at | DATETIME(3) | | |

#### 3.4.4 `announcement` 公告（配置，不分表）

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | PK | |
| **type** | **TINYINT** | IDX | **对齐原型四类**：1 **版本**（version）/ 2 **公告**（notice）/ 3 **活动**（event）/ 4 **合规**（compliance） |
| title / summary | VARCHAR(128) / VARCHAR(255) | | 标题 / 列表摘要 |
| body | MEDIUMTEXT | | 正文（**服务端渲染为安全 HTML 或结构化 block 数组**，禁止直接透传未过滤 HTML 到小程序 `rich-text`，防 XSS 与样式污染） |
| **pin** | TINYINT | IDX | **置顶**（列表排序：`pin DESC, publish_at DESC`） |
| status | TINYINT | IDX | 0 草稿 1 已发布 2 已下线 |
| publish_at / expire_at | DATETIME(3) | IDX | 生效窗口（**过期公告不删除**，用户从历史链接仍可打开，只是列表不展示） |
| created_at / updated_at | DATETIME(3) | | |

> **`type=4 合规`不是普通公告**：合规类公告（概率规则变更、限额调整、用户协议更新）**必须保留且不可下线**，且变更需走 `audit_log` + 二次审批（对齐 D3 最严合规口径）。这是"我们确实告知过用户"的唯一证据。

#### 3.4.5 ★ `user_daily_counter` / `user_session_counter`（必须服务端）

这两张表是 **v1.3 的合规证据表**，不是"前端体验优化"。原型把计数放在 `App.state.sessionPulls`（内存）里，刷新即归零——**这在服务端不可接受**：理性消费提示与每日限额是**监管可核查的合规义务**，若计数只存在客户端，等于"没有任何拦截记录"。

**`user_daily_counter` 每日计数（按 user_id HASH 分 32 表）**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | **UK(user_id, stat_date)** | |
| user_id | BIGINT | 分片键 | |
| **stat_date** | DATE | | **按 `Asia/Shanghai` 自然日**（服务端 `Intl.DateTimeFormat` 计算，**不用客户端时间、不用 UTC 直接切日**） |
| **free_used_json** | JSON | | **★ 各池今日已用免费次数**：`{"pool_xxx":1}`（对应 `card_pool.has_free`） |
| **draw_count_json** | JSON | | 各池今日已抽次数（对应 `card_pool.daily_limit`） |
| total_draw_count | INT | | 今日总抽数（统计与风控用） |
| total_cost_json | JSON | | 今日各币种消耗 `{diamond,ticket,dust}`（用于"累计消耗"展示） |
| created_at / updated_at | DATETIME(3) | | |

**`user_session_counter` 会话计数（按 user_id HASH 分 32 表）—— 理性消费拦截的判定源**

| 字段 | 类型 | 索引 | 说明 |
|---|---|---|---|
| id | BIGINT PK | **UK(user_id, session_key)** | |
| user_id | BIGINT | 分片键 | |
| **session_key** | VARCHAR(48) | | **会话标识**：优先用登录会话 `sess:{jti}`；未登录态用 `day:{YYYYMMDD}`（**这样"杀进程重进"也无法重置**） |
| session_draw_count | INT | | 本会话累计抽数（原型 `sessionPulls` 的服务端版本） |
| total_draw_count | INT | | 该用户累计抽数（长期口径，用于成长任务与统计） |
| **warn_level** | TINYINT | | **★ 已触发的提示等级**：0 未触发 / 1 已提示 50 / 2 已提示 100（**用"等级"而非"是否"，保证一个会话内每个阈值只弹一次且不会因并发重复弹**） |
| last_warn_at | DATETIME(3) | | 上次提示时间 |
| **rest_until** | DATETIME(3) | | **★ 用户选择"先休息"后的静默截止时间**（如 10 分钟），期间不再弹提示但**不阻止抽卡**（强制阻断违反用户体验，也非监管要求） |
| created_at / updated_at | DATETIME(3) | | |

> **为什么阈值配置在服务端而不是前端常量**：阈值（50/100）会随监管口径与运营策略调整（例如未成年人更低）。若写死在前端，调整需要发版（小程序还要审核）。服务端配置 `compliance_rule.warn_thresholds=[50,100]` + 文案模板，**前端只渲染服务端下发的弹窗内容**（对齐 Q2 的"零前端计算"原则）。
>
> **计数写入位置**：在抽卡 Lua 脚本成功后、响应返回前，由 Node 侧 `HINCRBY`（Redis 侧实时）+ Kafka 异步落 MySQL（与流水同一事件流，保证"流水条数 = 计数"可对账）。**Redis 是实时判定源，MySQL 是留证源**，两者每小时对账。


### 3.5 运营域

**`admin_user`**：`id, username(UK), password_hash(BCrypt), real_name, role_id, status, last_login_at, mfa_secret, created_at`
**`admin_role` / `admin_permission`**：RBAC 三表（role、permission、role_permission）
**`audit_log`（按月分表）**：`id, operator_id, operator_name, action, resource_type, resource_id, before_json, after_json, ip, user_agent, request_id, result, created_at` —— **所有配置写操作强制审计，含 before/after 全量 diff**
**`config_publish_record`（按月分表）**：`id, pool_id, version, action(DRAFT/GRAY/ONLINE/OFFLINE/ROLLBACK), gray_ratio, operator_id, reason, approval_id, created_at` —— 发布需二次审批（大额影响可配）
**`compliance_rule`（不分表，v1.3 新增）**：`id, code, warn_thresholds_json([50,100]), warn_copy_json({50:{title,desc,actions[]},100:{…}}), minor_daily_limit, realname_required, version, status` —— **理性消费拦截的阈值与文案全部配置化**（见 4.7），改口径不发版

### 3.6 "配置变更后历史记录如何保持语义正确"

**核心原则：流水只引用版本，从不引用当前配置。**

| 场景 | 问题 | 方案 |
|---|---|---|
| 卡牌改名/换立绘 | 历史记录展示新名字，用户困惑"我抽到的不是这张" | `draw_record` 冗余存 `card_id` + `rarity` + `pool_version`；**展示优先用卡牌当前信息，同时提供"抽卡当时的样子"查看入口**（读 `pool_version.snapshot_json`）。若卡牌被彻底删除 → 用快照兜底渲染 |
| 概率/保底规则调整 | 用户拿旧流水质疑概率 | `pity_snapshot + algorithm_version + seed + config_hash` 四要素支持 100% 重放；后台"流水详情"提供**重放按钮** |
| 卡池下线 | 历史记录找不到卡池信息 | `card_pool` 只置 `status=归档`，永不物理删除；`pool_version` 快照永久保留（> 存储成本极低） |
| 保底规则分组变更 | 用户跨池计数继承口径变了 | `pity_share_group` 变更**必须新建卡池版本**，且系统禁止在同 `pity_group` 内变更继承策略（发布时校验拦截）；如需变更，提供"补偿脚本"按新口径重算并审计留痕 |
| 卡牌下架 | 已获得的卡是否还能用/展示 | 已获得 `user_card` 永不受 `card.status` 影响（只影响能否被抽到） |
| 权重调整灰度中 | 两批用户看到的概率不同 | 后台概率公示页展示"当前生效版本"的对应用户所属版本概率（按 userId 命中灰度组判定），并在公示页标注版本号与生效时间 |

### 3.7 领域类图

```mermaid
classDiagram
    direction LR
    class CardPool {
        +Long id
        +String code
        +String name
        +int type
        +int costType
        +int costSingle
        +int costTen
        +String pityShareGroup
        +int totalLimit
        +boolean hasFree
        +String ruleVersion
        +int currentVersion
        +int status
        +LocalDateTime startAt
        +LocalDateTime endAt
        +isOpen(now) boolean
        +getEffectiveVersion(userId, grayRatio) int
    }
    class Card {
        +Long id
        +String code
        +String name
        +String title
        +int rarity
        +String series
        +String attr
        +String color
        +String style
        +String tagline
        +boolean isLimited
        +int totalStock
        +int duplicateToCurrency
        +String imageUrl
    }
    class PoolCardWeight {
        +Long poolId
        +Long cardId
        +int version
        +int rarity
        +int weight
        +boolean isUp
        +String upGroup
    }
    class GuaranteeRule {
        +Long id
        +String code
        +Map rarityWeight
        +SoftPity softPity
        +HardPity hardPity
        +UpGuarantee upGuarantee
        +TenPullRule tenPullRule
        +int crossPoolInherit
        +int version
        +validate() boolean
    }
    class PoolVersion {
        +Long poolId
        +int version
        +String configHash
        +String snapshotJson
        +int publishStatus
        +int grayRatio
    }
    class PoolConfig {
        +CardPool pool
        +GuaranteeRule rule
        +List~PoolCardWeight~ weights
        +Map cardsByRarity
        +getPoolVersion() int
        +getConfigHash() String
    }
    class PityState {
        +String userId
        +String pityGroup
        +int totalDrawCount
        +int sinceLastSsr
        +int sinceLastUr
        +int softPityCounter
        +int upMissCount
        +int usedCount
        +boolean closed
        +long version
        +toRedisHash() Map
        +fromRedisHash(Map) PityState
    }
    class DrawCommand {
        +String userId
        +Long poolId
        +int times
        +String requestId
        +int payType
        +long seed
    }
    class DrawResult {
        +String batchId
        +List~DrawItem~ items
        +PityState pityBefore
        +PityState pityAfter
        +CurrencySnapshot currency
        +String algorithmVersion
        +int poolVersion
    }
    class DrawItem {
        +int seq
        +Long cardId
        +int rarity
        +boolean isUp
        +boolean isNew
        +int pityType
        +Card card
    }
    class LuaDrawEngine {
        +eval(DrawCommand, PoolConfig) LuaDrawOutput
        -xorshift32(long seed) long
        -decideRarity(roll, PityState, GuaranteeRule) int
        -advancePity(PityState, int rarity, boolean isUp) void
        -decrSegmentStock(poolId, cardId, segments) boolean
    }
    class DrawService {
        +execute(DrawCommand) DrawResult
        +queryRequestStatus(userId, requestId) RequestStatus
        +getBatch(userId, batchId) DrawResult
        -loadConfig(poolId, userId) PoolConfig
        -pickCardInRarity(PoolConfig, int rarity, long seed) Card
        -publishEvent(DrawResult) void
        -cacheResult(requestId, DrawResult) void
    }
    class IdempotencyGuard {
        +tryAcquire(userId, requestId, ttl) AcquireResult
        +getCachedResult(userId, requestId) DrawResult
    }
    class CurrencyService {
        +getBalance(userId) CurrencySnapshot
        +deductInLua(userId, type, amount) long
    }
    class StockService {
        +initSegments(poolId, cardId, total, segCount) void
        +remaining(poolId, cardId) int
        +compensate(poolId, cardId, reqId) void
    }
    class DrawRecordRepository {
        +batchInsert(List~DrawRecord~) void
        +pageByUser(userId, query) Page~DrawRecord~
    }
    class AdminConfigService {
        +createDraft(poolId, dto) PoolVersion
        +publish(poolId, version, grayRatio, operator) void
        +rollback(poolId, toVersion, operator) void
        +simulateReplay(poolId, version, sampleSize) SimulateReport
    }
    class UserWallet {
        +String userId
        +long diamond
        +long ticket
        +long dust
        +int freeToday
        +Date freeDate
        +pickPayMethod(times, PayCapabilities, CardPool) int
    }
    class CardConvertLog {
        +String userId
        +Long cardId
        +int rarity
        +int count
        +int diamondGain
        +int dustGain
        +String requestId
    }
    class TaskDef {
        +Long id
        +String groupName
        +int rewardType
        +int rewardAmount
        +int triggerType
        +int targetValue
        +String action
        +int resetCycle
    }
    class TaskProgress {
        +String userId
        +Long taskDefId
        +String periodKey
        +int progress
        +int target
        +boolean completed
        +boolean claimed
    }
    class TaskClaim {
        +String userId
        +Long taskDefId
        +String periodKey
        +int rewardType
        +int rewardAmount
    }
    class ShopItem {
        +Long id
        +String name
        +int type
        +int amount
        +int priceDust
        +int stockType
        +int perUserLimit
        +boolean enabled
    }
    class ShopOrder {
        +String orderNo
        +String userId
        +Long itemId
        +int quantity
        +int priceDustTotal
        +int status
        +String requestId
    }
    class Announcement {
        +Long id
        +int type
        +String title
        +String summary
        +String body
        +boolean pin
        +int status
        +Date publishAt
    }
    class DailyCounter {
        +String userId
        +Date statDate
        +Map freeUsed
        +Map drawCount
        +int totalDrawCount
    }
    class SessionCounter {
        +String userId
        +String sessionKey
        +int sessionDrawCount
        +int warnLevel
        +Date restUntil
        +checkAndWarn(ComplianceRule, times) ConsumeWarn
    }
    class ComplianceRule {
        +String warnThresholdsJson
        +String warnCopyJson
        +int minorDailyLimit
        +int version
    }
    class PayCapabilities {
        +boolean free
        +boolean ticket
        +boolean diamond
    }

    CardPool "1" --> "1" GuaranteeRule : 引用
    CardPool "1" --> "*" PoolCardWeight : 版本化配置
    PoolCardWeight "*" --> "1" Card : 指向
    CardPool "1" --> "*" PoolVersion : 快照历史
    PoolConfig "1" o-- "1" CardPool
    PoolConfig "1" o-- "1" GuaranteeRule
    PoolConfig "1" o-- "*" PoolCardWeight
    DrawService ..> PoolConfig : 读取
    DrawService ..> LuaDrawEngine : 调用
    DrawService ..> IdempotencyGuard : 幂等
    DrawService ..> CurrencyService : 扣费
    LuaDrawEngine ..> PityState : 原子推进
    LuaDrawEngine ..> StockService : 分段扣减
    DrawService ..> DrawRecordRepository : 异步落库
    DrawResult "1" *-- "*" DrawItem
    DrawResult "1" *-- "1" PityState
    AdminConfigService ..> PoolVersion : 创建/发布
    UserWallet "1" .. "1" PityState : 同一 hash tag {u:uid}
    UserWallet "1" --> "*" CardConvertLog : 转化产出
    TaskDef "1" --> "*" TaskProgress : 用户进度
    TaskProgress "1" --> "0..1" TaskClaim : 领取(唯一键幂等)
    ShopItem "1" --> "*" ShopOrder : 兑换(唯一键幂等)
    DrawService ..> UserWallet : 扣费/择支付方式
    DrawService ..> PayCapabilities : 前置校验
    DrawService ..> SessionCounter : 理性消费计数
    SessionCounter ..> ComplianceRule : 阈值与文案
    AdminConfigService ..> TaskDef : 配置
    AdminConfigService ..> ShopItem : 配置
    AdminConfigService ..> Announcement : 发布
```

---

## 4. D. 概率与保底状态机

### 4.1 支持的保底模型（全部可配置，无需改代码）

| 模型 | 说明 | 配置字段 | 持久化状态 |
|---|---|---|---|
| **固定概率** | 每抽独立，稀有度按固定权重 | `rarity_weight_json` | 仅累计计数 |
| **软保底递增** | 第 N 抽起，目标稀有度权重逐抽爬升，直至上限 | `soft_pity_json{rarity,startAt,stepPerDraw,maxWeight}` | `sinceLastSsr` / `softPityCounter` |
| **硬保底** | 第 M 抽**必定**出目标稀有度（权重强制为 100%） | `hard_pity_json{rarity,atDraw}` | `sinceLastSsr` |
| **UP 大保底** | 出目标稀有度但非 UP → 下次目标稀有度**必定**为 UP | `up_guarantee_json{upRarity,afterMissCount}` | `upMissCount` |
| **小保底/定轨** | 指定目标卡，歪 N 次后必中指定卡（原神式） | `up_guarantee_json.targetCardId + afterMissCount` | `upMissCount` + `targetCardId` |
| **★ ≥SR 间隔保底（跨抽口径，v1.4 勘误）** | **每 `srInterval` 抽（默认 10）必出 ≥SR**——**不区分单抽/十连**，按用户在该保底组的**累计抽数**判定。十连的第 10 抽只是"计数恰好走到 10"的**自然结果，不存在独立的"十连分支"** | `sr_interval_json{"srInterval":10,"minRarity":4}`（旧名 `ten_pull_rule_json` 保留兼容）；代码常量名 `rule.srInterval` | **必须持久化**：`user_pity_state.since_last_sr_above`（原型 `pity.since4` 的服务端对应物）。**必须在"计数到 10 的那一抽"的稀有度判定阶段作为约束生效**（见 2.5.1 / Q1），禁止事后改写 |
| **每池/每日上限** | 每用户每日抽数上限 | `card_pool.daily_limit` | `user_daily_counter.draw_count_json` |
| **★ 每用户总次数上限**（v1.3 新增） | 卡池生命周期内该用户**累计可抽次数**上限，用尽即**永久关闭** | `card_pool.total_limit`（新手池 = **50**） | `user_pity_state.used_count`（与保底计数同 key，保证原子） |
| **★ 每日免费单抽**（v1.3 新增） | 每自然日 1 次免费单抽，**优先级高于券与钻石** | `card_pool.has_free` + `user_currency.free_today` | `user_daily_counter.free_used_json`（按 `Asia/Shanghai` 自然日重置） |
| **★ 4 星 UP（无大保底）**（v1.3 新增） | 出 SR 时 50% 为该池 `up4`，**歪了不会"下次必中"** | `pool_card_weight.is_up + up_group='UP4'`；`guarantee_rule.up_guarantee_json.upRarity=5`（**只对 5 星设大保底**） | 无（**不持久化**，纯概率） |

> **★ 三条新增规则的语义边界（极易实现错，逐条钉死）**

| 规则 | 正确语义 | 常见错误实现 |
|---|---|---|
| **新手池总次数上限 50** | 该用户在新手池的**生命周期累计抽数** ≤ 50；第 50 抽之后卡池对本用户进入 **`CLOSED` 终态**（按钮置灰 + 文案"新手池已完成"，从卡池列表移入"已结束"分组）。计数落 `user_pity_state.used_count`，与 `sinceLastSsr` 在**同一个 Redis hash、同一个 Lua 脚本**里 `HINCRBY`，因此不会"并发破限" | ① 用 `daily_limit` 冒充（每天能再抽 50 次）；② 用前端 `App.state.pity.beginner.used` 计数（刷新即绕过）；③ 只在"进入抽卡"时校验、扣费前不校验（并发可超抽） |
| **每日免费单抽** | 仅当 `has_free=1` **且** `today > free_date` 时可免费抽 1 次；**只有单抽能用免费次数**（十连不吃免费）；免费抽**仍然消耗保底计数**、**仍然计入理性消费计数**、**仍然落抽卡流水** | ① 免费抽不落流水（"免费送的东西不用记"——错，合规要求全部可查）；② 免费抽不推进保底（用户会觉得"我白抽了"）；③ 十连时"1 次免费 + 9 次付费"混合扣减（口径混乱，见 3.3 币种边界） |
| **4 星 UP 无大保底** | `rarity=4` 时按 `up4` 组权重占比抽样（原型等价于 **50%**）；**歪了就是歪了**，不产生"下次必中"状态。**5 星的 `upMissCount` 完全不受 4 星结果影响** | ① 复用 5 星的 `upMissCount`（导致"SR 歪一次 → 下一张 SSR 必 UP"的严重超发）；② 把 4 星 UP 也写进 `up_guarantee_json`（配置层就错了）；③ 十连保底补出来的 4 星不给 UP 判定（用户会质疑"必出 SR 那次为什么不算 UP"— 正确做法是**补出来的 4 星同样走 UP 判定**） |


**组合生效顺序（Lua 脚本内固定优先级，保证确定性）**

```
前置校验（在脚本第 2 步之后、扣费之前，顺序即合规口径）：
  0.1) 卡池时间窗 / status / total_limit 是否已用尽（用尽 → 30001/30010）
  0.2) 今日免费次数（has_free && free_today>0）
  0.3) 抽卡券余额是否 >= times
  0.4) 钻石余额是否 >= 剩余次数 * cost_single
  0.5) 每日上限 draw_count + times <= daily_limit
  0.6) 支付方式按 免费 > 抽卡券 > 钻石 选定（不可跨币种混扣，见 3.3 / 4.6）

for i in 1..times:
    1) 硬保底判定：若 sinceLastSsr + 1 >= hardAt → 强制 rarity = hardRarity（跳过轮盘） goto 5
    2) 计算动态权重：base = rarity_weight[r]; 若已进入软保底区间 → base[softRarity] += step*(sinceLastSsr-startAt)，上限 maxWeight
    3) 权重轮盘抽样 → rarity
    4) ★ ≥SR 间隔保底约束（跨抽口径）：若 sinceLastSrAbove + 1 >= rule.srInterval
         → rarity = max(rarity, minRarity)，pityType = 4，intervalConstrained = true
       ★ 判定依据是"**该保底组的累计计数**"，不是"本次请求的第几次"；因此单抽也会在第 10 次触发，
         十连只是"恰好一次请求里走到 10"。★ 只在这一抽的判定阶段生效，禁止抽完后改写（见 2.5.1 / Q1）
    5) UP 判定：
         若 rarity == 5 且本池有 UP5 → upMissCount >= afterMissCount ? 必为 UP : 按 UP 卡权重占比抽样
         若 rarity == 4 且本池有 UP4 → 按 UP4 组权重占比抽样（★ 无大保底，不读写 upMissCount）
    6) 限量层判定（若该稀有度含限量卡且库存 >0）：按限量卡权重抽样 + DECR 分段库存
    7) 推进状态：sinceLastSsr++；若 rarity >= minRarity(≥SR) → sinceLastSrAbove = 0，否则 sinceLastSrAbove++；
                 若 rarity==hardRarity → sinceLastSsr=0 且 softPityCounter=0；
                 若命中 UP5 → upMissCount=0；若出 hardRarity 但非 UP → upMissCount++；
                 used_count += 1（对齐 total_limit）；free_used / draw_count 同步 +1（对齐 daily_limit）
```


> **顺序即概率定义**：这套顺序必须在 `algorithm_version` 中文档化。任何顺序调整都是概率变更，必须升 `algorithm_version` 并公告。**"按批次"与"按抽数"两种口径更不能混用**（见 2.5.1 红线 4）：`srInterval` 是**跨抽累计**口径，不是"一次请求内的第几次"。

### 4.2 保底状态机（`user_pity_state`，按 `pity_group` 粒度）

```mermaid
stateDiagram-v2
    direction LR
    [*] --> NORMAL : 初始化(首次抽该组卡池)

    NORMAL : NORMAL 常态期
    NORMAL : sinceLastSsr < softStartAt(如 74)
    NORMAL : 按基础权重抽样

    SOFT : SOFT 软保底期
    SOFT : softStartAt ≤ sinceLastSsr < hardAt(如 74~89)
    SOFT : 目标稀有度权重逐抽 +step(如+6%)

    HARD_READY : HARD_READY 硬保底临界
    HARD_READY : sinceLastSsr + 1 ≥ hardAt
    HARD_READY : 下一抽强制目标稀有度

    UP_MISSED : UP_MISSED 大保底已激活
    UP_MISSED : upMissCount ≥ afterMissCount
    UP_MISSED : 下次命中目标稀有度时强制为 UP

    CLOSED : CLOSED 终态（总次数用尽）
    CLOSED : used_count ≥ card_pool.total_limit（新手池 50）
    CLOSED : 不可再抽，仅可查看 / 转化 / 查看记录

    NORMAL --> NORMAL : 抽卡(非目标稀有度)<br/>sinceLastSsr++ / 计入 UP 歪
    NORMAL --> SOFT : sinceLastSsr 达到 softStartAt
    SOFT --> SOFT : 抽卡(非目标稀有度)<br/>权重递增 / sinceLastSsr++
    SOFT --> HARD_READY : sinceLastSsr 达到 hardAt-1
    HARD_READY --> NORMAL : 抽卡 → 强制目标稀有度<br/>且命中UP → sinceLastSsr=0, upMissCount=0
    HARD_READY --> UP_MISSED : 抽卡 → 强制目标稀有度<br/>但非UP → upMissCount++
    NORMAL --> NORMAL : 抽卡命中目标稀有度且为UP<br/>→ 全计数重置
    NORMAL --> UP_MISSED : 抽卡命中目标稀有度但非UP<br/>→ sinceLastSsr=0, upMissCount++
    SOFT --> NORMAL : 抽卡命中目标稀有度且为UP<br/>→ 全计数重置
    SOFT --> UP_MISSED : 抽卡命中目标稀有度但非UP<br/>→ 全计数重置 + upMissCount++
    UP_MISSED --> NORMAL : 抽卡命中目标稀有度<br/>→ 强制UP / 全计数重置
    NORMAL --> CLOSED : used_count 达到 total_limit
    SOFT --> CLOSED : used_count 达到 total_limit
    HARD_READY --> CLOSED : used_count 达到 total_limit
    UP_MISSED --> CLOSED : used_count 达到 total_limit
    CLOSED --> [*]
```

**状态推进的确定性伪码（Lua 内）**

```
advance(pity, rarity, isUp, rule, pool):
  pity.totalDrawCount += 1
  pity.usedCount += 1                                   -- ★ 对齐 card_pool.total_limit
  if pity.usedCount >= pool.totalLimit then pity.closed = true   -- ★ 新手池 50 封顶 → CLOSED
  -- ★ ≥SR 间隔计数（跨抽口径，单抽/十连同一条路径）
  if rarity >= rule.srInterval.minRarity:
      pity.sinceLastSrAbove = 0                      -- 出了 ≥SR，间隔计数归零
  else:
      pity.sinceLastSrAbove += 1                     -- 下一抽若达到 rule.srInterval 即强制 ≥SR
  if rarity >= rule.hardPity.rarity:
      pity.sinceLastSsr = 0                       -- 出了目标稀有度，硬保底计数归零
      pity.softPityCounter = 0
      if isUp: pity.upMissCount = 0
      else:    pity.upMissCount += 1              -- 歪了，激活大保底（★ 仅 5 星；4 星不入此分支）
  else:
      pity.sinceLastSsr += 1
      if pity.sinceLastSsr >= rule.softPity.startAt: pity.softPityCounter += 1
```

### 4.3 跨卡池计数：共享与继承策略

| 策略（`cross_pool_inherit`） | 语义 | 适用场景 | 实现 |
|---|---|---|---|
| **0 独立** | 每个卡池各自计数 | 完全不同主题的卡池 | `pity_state` 的 `pity_group = pool.code` |
| **1 同组继承**（推荐默认） | `pity_share_group` 相同的池共享计数与 UP 状态 | 一个主题的多个 UP 池轮换（最常见） | `pity_group = pool.pity_share_group`，状态 key 只依赖组 |
| **2 全局继承** | 所有池共享硬保底计数（UP 状态仍按组独立） | 全游戏统一保底 | 双 key：`{u:id}:pity:GLOBAL`（硬保）+ `{u:id}:pity:{group}`（UP） |

**首版实际使用的三个保底分组（对齐原型 `POOLS[].pityGroup` / `shareWith`，即 `cross_pool_inherit` 的落地取值）**

| `pity_share_group` | 卡池 | 继承策略 | 原型公示文案（用户可见，逐字一致） |
|---|---|---|---|
| `limited_s1` | 限定池（当前 UP 池 + 下期限定池） | **同组继承（=1）** | 「与后续限定池共享保底进度」 |
| `permanent` | 常驻池 | **独立（=0）** | 「常驻池独立保底，不与限定池共享」 |
| `beginner` | 新手池 | **独立 + `total_limit=50`** | 「新手池独立计数，至多抽取 50 次」 |
| （归档）已结束池 | 已下线限定池 | 计数已继承至同组新池 | 「已结束，保底进度已继承至…」 |

> **这三行是"可配置能力"的首版实例，不是硬编码**。新增主题赛季只需新增一行 `pity_share_group`；`beginner` 是唯一带 `total_limit` 的组，其余组 `total_limit=0`（不限）。

**卡池切换时的计数处理（运营规则，必须明确写进公示）**

| 卡池切换场景 | 处理 | 说明 |
|---|---|---|
| 同组新池上线（旧池下线） | **计数与 UP 状态全部继承** | 用户不因换池而损失保底进度 |
| 同组新池上线（旧池仍在线） | 共享同一计数（并发抽两个池也连续累计） | 需在公示页说明"同组卡池共享保底进度" |
| 不同组池切换 | 不继承 | 各自独立 |
| 卡池归档后重新上线 | **按新组处理**（计数从 0）或**恢复历史组状态** | 由运营配置 `resumePityState: true/false`，默认恢复 |
| 规则版本升级 | `algorithm_version` 升版；**存量 `sinceLastSsr` 不重置**（保护用户） | 仅在"硬保底阈值下调"时需公告 + 可选择给补偿 |

> **红线约束**：`pity_share_group` 与 `cross_pool_inherit` 一旦有用户抽过该池，**禁止修改**。后台发布校验会拦截；如需变更，只能新建卡池（新 code）+ 人工补偿方案，并留审计。

### 4.4 保底进度对外展示（三端一致）

| 展示项 | 数据来源 | 说明 |
|---|---|---|
| 距硬保底还差 N 抽 | `hardAt - sinceLastSsr` | 若池配置了"不展示保底进度"，则不返该字段，前端不渲染（合规与运营策略差异，由配置开关控制） |
| 软保底是否已激活 | `sinceLastSsr >= softStartAt` | 前端 `PityBar` 进入高亮态 |
| 大保底是否已就绪 | `upMissCount >= afterMissCount` | 展示"下次必中 UP"徽标 |
| 当前概率明细 | 服务端实时计算并下发（**不在前端计算**） | 前端只渲染，避免三端算错 |

### 4.5 概率公示（合规实现要点）

> ✅ **已确认（2026-11-13，D3/D4）**：面向中国大陆公开发行、上架应用商店（iOS 走 IAP）、首版不做真实货币充值。因此下列合规项**全部在首版范围内**，实现要点见下表。

| 合规要求 | 出处（需法务最终确认） | 实现要点 |
|---|---|---|
| **必须公示随机抽取类道具的概率** | 国内：游戏上线需版号审批，出版署对"随机抽取"概率公示有明确要求；原文化部亦要求公示 | 独立"概率公示"页面（`/pools/{code}/rates`），展示每个稀有度的综合概率（含保底折算后的**实测综合概率**）、单卡权重、保底规则完整文字说明 |
| **公示概率须与实际一致** | 同上 | 概率由服务端下发；后台提供"公示概率 vs 仿真实测"对账报表（卡方检验）；**★ v1.3 升级为发布硬门禁：仿真值与公示值的偏差 ≤ 0.05 个百分点，否则阻断发布**（见下方 Q2） |
| **保底规则须完整披露** | 同上 | 文字模板化配置在 `guarantee_rule`，后台可编辑，公示页直接渲染；包含"软保底起始抽数/递增步长/硬保底抽数/UP 大保底/跨池继承规则" |
| **iOS 应用内购 + 抽卡概率披露** | Apple App Store Review Guideline 3.1.1（IAP 强制）与 loot box 概率披露要求 | iOS App 抽卡消耗的货币**必须**通过 StoreKit 购买；概率公示页需在 App 内可直达 |
| **虚拟支付限制** | 微信小程序平台规则：iOS 端小程序**不允许**虚拟支付（不允许引导至外部支付） | **重大约束**：iOS 微信小程序内的付费抽卡需走"不在小程序内完成支付"的方案或仅保留免费/券抽。**必须在需求确认阶段定案** |
| **未成年人保护 / 消费限额** | 国内防沉迷与未成年人消费限制要求 | 需接入实名认证（可选）+ 未成年消费限额；抽卡前展示"概率公示"入口（一键可达） |
| **冷静/提示** | 行业惯例 | 连续抽卡 N 次后弹出"理性消费提示"（可配置）；展示累计消耗 |

**公示页实现要点：**

1. **数据端到端一致**：公示数据由 `GET /pools/{code}/rates` 返回，字段与 `guarantee_rule` 同源，**前端零计算**。
2. **版本化留痕**：公示页展示"规则版本 + 生效时间 + 生效范围（是否灰度）"，历史版本可查（对应 `pool_version`）。
3. **综合概率展示**：除基础概率外，展示"含保底的长期综合概率"（由离线仿真生成后写入配置），如"SSR 综合概率 1.60%"。**该数值必须经 Q2 的硬门禁验证后才允许写进配置**。
4. **单卡展示**：UP 卡单独标注权重与"占 SSR 比例"，避免误导。
5. **三端一致**：公示页为纯静态渲染（`shared` 中的 `RateTable` 组件，三端共用），确保 Web/小程序/App 完全一致。

#### 4.5.1 ★ Q2：公示概率必须"仿真验证"，不能直接背书原型的数字

原型 `RULE.rates` 已给出如下公示口径（`prototype/js/data.js`）：

| 稀有度 | 基础概率 | 综合概率（含保底） | 保底说明 |
|---|---|---|---|
| SSR（5★） | **0.600%** | **1.600%** | 最多 90 抽必出 |
| SR（4★） | **5.100%** | **13.000%** | 每 10 次必出 SR 及以上 |
| R（3★） | **94.300%** | **85.400%** | — |

**问题：这组"综合概率"是硬编码常量，没有任何可复现的推导过程。** 公示页展示一个"我们算出来的数字"却拿不出算法与样本量，等于**虚假披露**——监管抽查时这是最严重的一类问题（比概率偏低更严重）。

**v1.3 处理：把"综合概率"从"人工填的数字"升级为"仿真产出的数字"，并加硬门禁。**

| 环节 | 要求 |
|---|---|
| **产出方式** | 用与服务端**完全同一份** Lua 抽卡逻辑（不是另写一份 JS 模拟器）跑 **1000 万抽 × 至少 100 个独立 seed**；输出各稀有度出现频率及其 95% 置信区间。**模拟器必须复用被测代码**，否则模拟的是模拟器而不是线上逻辑 |
| **写入字段** | 仿真结果写入 `guarantee_rule.rarity_weight_json` 的同级字段 `simulated_rate_json`（含 `sampleSize / seeds / simulatedAt / algorithmVersion / configHash / rates / ci95`），与公示页字段一一对应 |
| **★ 硬门禁（红线）** | **`abs(仿真综合概率 - 公示综合概率) ≤ 0.05 个百分点`（即 0.0005 绝对值）**，任一稀有度超差 → **发布流程直接阻断**，错误码 `40005 公示概率与仿真不符`。不允许"人工确认后强制发布"的旁路开关 |
| **卡方检验** | 同时跑 `χ²` 拟合优度检验（自由度 = 稀有度档数-1），`p > 0.01` 才视为"分布符合预期"；`p` 值一并写进报告 |
| **可复核** | 报告随 `pool_version` 快照一起**永久保存**（发布单附件），任何人可用 `algorithm_version + config_hash` 重跑复现同一份报告 |

**⚠️ 对原型数字的具体质疑（不背书，需仿真确认）**

| 质疑点 | 说明 |
|---|---|
| **SR 综合 13.000% 偏高，需严格验证** | 在"每 10 抽必出 SR+"约束下，SR 的理论下限约为 `1/10 = 10%`（每 10 抽至少 1 张），叠加 5.1% 基础概率后，综合值落在 **11%~13%** 区间是可能的，但 **13.000% 恰好是一个"整数三位有效"的漂亮数字，非常像人工填的目标值而非仿真结果**。必须以仿真输出为准：若仿真给出 11.7%，则公示页必须写 11.7%，**不能为了好看写 13.0%** |
| **SSR 综合 1.600%** | 在"0.6% 基础 + 74 抽起每抽 +6% + 90 抽硬保底 + UP 大保底不改变 SSR 总量"下，理论综合值约 `1/(期望抽数)`；`1.6%` 对应"平均 62.5 抽出一张 SSR"，与 0.6% 基础 + 软保底的设计**量级相符**，可以通过，但同样以仿真值为准 |
| **R 综合 85.400%** | 应为 `100% - 1.6% - 13.0% = 85.4%`（互补关系）。**只要 SSR/SR 任一调整，R 必须同步重算**，不能三处独立维护。建议公示页的 R 值**由前两者计算得出**（服务端计算，不落库），从根上消除"三者加不到 100%"这类低级错误 |
| **4 星 UP 50% 是否影响 SR 综合概率** | **不影响**（UP 只改变"出哪张 SR"，不改变"出不出 SR"）。但公示页必须把"SR 中 UP 卡占比 50%"单独说明，否则用户会误以为"UP 概率 = 50% × 13% = 6.5% 出 UP 卡" |

### 4.6 ★ 抽卡前置校验与支付方式选择（服务端权威，v1.3 新增）

抽卡接口的最外层不是"扣多少钱"，而是"**这笔请求允许用哪种资源支付**"。原型把这套判断写在 `js/app.js:116-160` 的 `openConfirm()` 里（`pay = useFree ? 'free' : (ticket>=count ? 'ticket' : 'diamond')`），并**在 iOS 小程序里直接把钻石按钮从 DOM 里删掉**。服务端必须把这套规则实现为**强制的、可审计的**前置校验，而不是"前端不带这个参数就没事"。

**校验顺序（不可调换，顺序即错误码语义）**

```
POST /api/v1/draw/execute  →  Lua 脚本内前置校验（原子，见 4.1 步骤 0）
 1. 卡池可抽？       时间窗内 / status=2 / 未归档        → 否：30001 卡池未开放 / 30002 已下线
 2. 总次数未用尽？   pity.used_count + times <= total_limit → 否：30010 超过新手池次数上限
 3. 每日上限未超？   draw_count + times <= daily_limit      → 否：30005 超出每日上限
 4. 支付能力允许？   由 getPayCapabilities() 决定可用集合（见 6.5 第 21 项）  → 否：30011 当前端不支持该支付方式
 5. 按优先级选题支付方式：免费 > 抽卡券 > 钻石
      a) has_free && free_today>0 && times==1  → 用免费次数（不扣任何余额）
      b) ticket_balance >= times               → 扣券
      c) diamond_balance >= times*cost_single  → 扣钻
      d) 以上皆不满足                            → 30003 钻石不足 / 30004 抽卡券不足
 6. 原子扣减 + 抽卡（同脚本，见 2.2/2.3）
```

**四条硬规则**

| # | 规则 | 原因 |
|---|---|---|
| 1 | **服务端必须独立计算支付方式，不信任客户端传的 `payType`**。客户端传来的 `payType` 只作为"期望值"参与校验（不一致 → `30011`），**最终以服务端计算结果为准** | 客户端可被篡改；iOS 小程序"没有钻石按钮"只是 UI 事实，服务端必须还有一道"该端不允许钻石"的判定，否则改包即可绕过 |
| 2 | **不允许跨币种混合扣减**：`times=10` 而 `ticket=6` 时，**不**做"6 券 + 4 钻"，直接判定券不足（若钻石够 10 抽则可整体走钻石） | 混合扣减会让流水、退款、客服解释全部复杂化，且用户难以预期（原型也是整单择一） |
| 3 | **免费次数只对单抽生效**（`times==1`），且**优先于券**（券可以留到明天用，免费今天过期） | 对齐原型 `free > ticket > diamond`，且符合用户利益（不浪费） |
| 4 | **iOS 小程序的支付能力矩阵由服务端下发**（`{free:true, ticket:true, diamond:false}`），服务端在步骤 4 拦截，前端在 UI 上不渲染钻石按钮——**两道都要有** | 单靠前端＝合规风险（改包绕过）；单靠后端＝用户点了没反应（体验差）。见 6.5 第 21 项 |

### 4.7 ★ 理性消费与合规拦截（v1.3 新增）

原型在**会话累计 50 抽与 100 抽**时各弹一次提示（`prototype/js/app.js:256`、`320-323`），弹窗提供三个出口：**查看统计 / 先休息 / 继续抽取**。这是国内随机抽取类产品的常见合规动作（"冷静期提示"），但原型把计数放在内存 `App.state.sessionPulls`——**刷新即归零**，不具备任何留证能力。

**v1.3 落地要求：计数与判定全部服务端化。**

| 关注点 | 实现 |
|---|---|
| **计数载体** | `user_session_counter`（见 3.4.5）。`session_key` = 登录会话 `sess:{jti}`；**未登录/换设备也共用 `day:{YYYYMMDD}`**，所以"杀进程重进"不能清空计数 |
| **写入时机** | 抽卡成功响应返回前：Redis `HINCRBY cnt:session:{uid}:{sessionKey} drawCount times`；与抽卡流水同一 Kafka 事件异步落 MySQL（保证"流水条数 = 计数"可对账） |
| **阈值判定** | 服务端配置 `compliance_rule.warn_thresholds = [50, 100]`（可调，未成年人可配更低）。判定用"**跨越阈值**"而非"等于阈值"：`prev < T && prev + times >= T` → 触发（否则一次十连从 48 跳到 58 会漏掉 50 这一档） |
| **只弹一次** | `warn_level` 单调递增（0→1→2）；同一个阈值在一个 `session_key` 内只触发一次，**并发多端也不会重复弹**（`HSETNX` + 等级比较） |
| **文案下发** | 弹窗标题/正文/三个按钮文案**全部由后端在抽卡响应里带回**（`consumeWarn: {level, title, desc, actions:[…]}`），与概率公示同一原则：**前端零计算、零硬编码文案**。改文案不发版 |
| **三个出口的语义** | ① **查看统计** → 跳 `pages/history/stats`（用户看到"我抽了多少、花了多少"，这是提示的目的）；② **先休息** → 写 `rest_until = now + N 分钟`，期间不再弹提示但**不阻止抽卡**；③ **继续抽取** → 记 `warn_ack_at`，继续正常流程。**没有任何一个出口是"禁止抽卡"**——监管要求是"提示"，不是"强制中断" |
| **与每日限额的区别** | 每日限额（`daily_limit`/`total_limit`）是**硬拦截**（拒绝请求）；理性消费提示是**软提示**（只弹窗，不拒绝）。两者不可混为一谈，也不可互相替代 |
| **留证** | `user_session_counter` + `draw_record` + `compliance_rule` 版本号三者构成"我们确实提示过"的完整证据链；保留期与抽卡记录一致（≥ 180 天，按 D3 最严口径） |

**为什么这样能满足国内合规要求**

| 合规诉求 | 本方案的对应能力 |
|---|---|
| 需对连续/大额抽取行为作出提示 | 阈值可配的弹窗拦截（50/100 起步，可下探至未成年人档位） |
| 提示必须真实发生、可核查 | 计数在服务端、弹窗内容由服务端下发、`warn_level` 与 `warn_ack_at` 落库留痕 |
| 不得诱导继续消费 | 弹窗**必须包含"先休息"出口**，且不得使用"再抽一次必出"类诱导文案（文案走审核，落 `compliance_rule.warn_copy_json` 版本管理） |
| 需展示累计消耗 | 「查看统计」出口直达 `GET /api/v1/draw/stats`（总抽数 / 5 星数量 / 5 星平均垫抽 / 累计消耗钻石） |
| 未成年人保护 | `compliance_rule.minor_daily_limit` + 实名状态（`/compliance/status`）联合判定；未实名按最严档位（可配） |


---

## 5. E. 接口契约

### 5.1 通用规范

**统一响应结构**

```json
{
  "code": 0,
  "message": "ok",
  "data": { },
  "traceId": "8f3a...c21",
  "serverTime": 1772345678901
}
```

- `code=0` 表示成功；非 0 必带 `message`（可直接展示给用户的中文文案）与 `data.detail`（诊断用，仅测试环境返回）
- HTTP 状态码：业务错误统一返回 **200**（避免网关/小程序对非 2xx 的错误处理差异），仅鉴权失败返 **401**、权限不足 **403**、限流 **429**
- 时间统一 **ISO 8601 带时区**（`2026-03-01T12:00:00.000+08:00`）或毫秒时间戳（配置项，默认时间戳，小程序兼容性更好）
- 分页：**游标分页（cursor）为主**（流水量大，offset 分页会深翻页变慢），后台表格用 `page + size`（可容忍）

**错误码规范（与 `packages/shared/constants/errorCode.ts` 一一对应）**

| 段位 | 域 | 示例 |
|---|---|---|
| `0` | 成功 | `0` |
| `1xxxx` | 通用/参数 | `10001 参数校验失败`、`10002 请求过于频繁`、`10003 资源不存在` |
| `2xxxx` | 认证/用户 | `20001 未登录`、`20002 token 过期`、`20003 账号被封禁`、`20004 实名未完成` |
| `3xxxx` | 抽卡业务 | `30001 卡池未开放`、`30002 卡池已下线`、`30003 钻石不足`、`30004 抽卡券不足`、`30005 超出每日上限`、`30006 重复请求(处理中)`、`30007 限量卡已售罄`、`30008 抽卡服务繁忙`、`30009 卡牌数量不足(不可转化)`、`30010 已超出卡池总次数上限`、`30011 当前端不支持该支付方式`、`30012 任务条件未达成`、`30013 星尘不足`、`30014 商品已售罄或未开放`、`30015 抽卡结果确认中` |
| `4xxxx` | 后台/配置 | `40001 无操作权限`、`40002 配置校验失败`、`40003 存在进行中灰度`、`40004 规则不可变更(已有用户抽卡)`、`40005 公示概率与仿真不符(阻断发布)` |
| `5xxxx` | 系统 | `50001 内部错误`、`50002 依赖服务不可用`、`50003 降级中` |

### 5.2 用户端接口清单

> **v1.3 重新编号**：v1.2 为 14 条（U01~U14），与 29 个页面无法一一对应。v1.3 扩为 **32 条用户端接口 + 3 条鉴权接口**，按域分 7 组。**§6.1 的"依赖接口"列引用的是本表编号**，两处必须一致（CI 有脚本校验页面引用的编号存在于本表）。

#### 5.2.1 卡池与公示（U01~U05）

| # | 方法 | 路径 | 入参 | 出参（关键字段） | 说明 |
|---|---|---|---|---|---|
| U01 | GET | `/api/v1/app/bootstrap` | `platform` `version` | `{themes[{id,name,swatches}], defaultTheme, announcements[{id,type,title,pin}], activePools[{id,name}], compliance{realnameRequired,warnThresholds}, serverTime}` | **启动聚合接口**（启动页/首屏唯一请求）：主题清单、置顶公告、在售池摘要、合规开关一次取回，避免首屏 4 次串行请求 |
| U02 | GET | `/api/v1/pools` | `status?` `type?` `cursor?` `size=20` | `list[{id,code,name,type,typeLabel,status,startAt,endAt,remainSeconds,hasFreeDraw,totalLimit,usedCount,pityGroup,shareWith,tagline}]` | 卡池列表（按 **在售/预告/已结束/已关闭** 分组；`shareWith` 即"保底继承"公示文案） |
| U03 | GET | `/api/v1/pools/{code}` | `code` | `{pool, costType,costSingle,costTen, schedule, up5[], up4[], pityProgress, hasFree, freeToday, totalLimit, usedCount, ruleVersion}` | 卡池详情 |
| U04 | GET | `/api/v1/pools/{code}/cards` | `code` `rarity?` `cursor?` `size=20` | `list[{cardId,name,title,rarity,series,attr,style,color,thumbUrl,isUp,isOwned}]` | 卡池内容一览（未获得展示剪影） |
| U05 | GET | `/api/v1/pools/{code}/rates` | `code` | `{ruleVersion, effectiveAt, scope, rarityRates[{rarity,baseRate,comprehensiveRate,pityNote}], up5[{cardId,name,weight,rate}], up4[{cardId,name,share}], guaranteeText[], inheritanceNote, simulated{sampleSize,simulatedAt,ci95}}` | **概率公示**（4.5）：`comprehensiveRate` 必须来自仿真（4.5.1 Q2），前端**零计算** |

#### 5.2.2 抽卡与弱网回查（U06~U08）★

| # | 方法 | 路径 | 入参 | 出参（关键字段） | 说明 |
|---|---|---|---|---|---|
| **U06** | **POST** | **`/api/v1/draw/execute`** | `{poolId, times:1\|10, requestId(必填 UUIDv7), expectPayType?:1\|2\|3}`<br>Header: `X-Request-Id` 同值 | `{batchId, algorithmVersion, poolVersion, payType(实际使用), costAmount, cards[{seq,cardId,name,title,rarity,isUp,isNew,isPityTriggered,pityType,style,color,tagline,rarityEffect}], pity{sinceLastSsr,hardAt,softActive,upReady,usedCount,totalLimit,closed}, currency{diamond,ticket,dust,freeToday}, consumeWarn?:{level,title,desc,actions[]}, queued:false}` | **★ 核心抽卡**（幂等）。`expectPayType` 仅作校验（4.6 规则 1）；`consumeWarn` 为服务端下发的理性消费弹窗（4.7） |
| U07 | GET | `/api/v1/draw/batches/{batchId}` | `batchId` | 同 U06 的 `cards/pity/currency` 结构 | **批次详情/结果回查**（结果页刷新、历史页进批次、换端查看均走此接口）。**按 batch 维度，不依赖 requestId** |
| **U08** | **GET** | **`/api/v1/draw/requests/{requestId}`** | `requestId`（路径） | `{state:'DONE'\|'PENDING'\|'FAILED', batchId?, cards[]?, pity?, currency?, preDeductAmount, preDeducted:boolean, payType?, estimatedDoneInMs?, failReason?}` | **★ 弱网补单/回查（v1.3 新增）**：**只读幂等键状态，不产生新抽卡**。见下方说明 |

**★ U08 与 §2.3 前滚日志的对应关系（这是它能工作的唯一原因）**

`U08` 读的就是 §2.3 里那份**自描述前滚日志** `idem:{u:<userId>}:{requestId}`，不需要额外存储：

| 日志值前缀 | 映射到 `state` | 返回内容 | 客户端行为 |
|---|---|---|---|
| `DONE\|…`（或结果缓存命中） | `DONE` | 完整 `batchId + cards + pity + currency` | 直接进结果页（**等同首次成功的响应**） |
| `PENDING\|seed\|algVer\|configHash\|pityBefore\|raritySeq\|upSeq\|balance` | `PENDING` | `preDeductAmount`（已预扣金额，从 `balance` 与 `pityBefore` 推算）、`estimatedDoneInMs` | 展示"处理中，请稍候"，**指数退避轮询**（1s/2s/4s，上限 15s）；**绝不重新发起 U06** |
| `FAILED\|reason` | `FAILED` | `failReason` + `preDeducted:false` | 允许用户重新发起（**新 requestId**） |
| 键不存在（TTL 1800s 内未写 → 请求根本没到达服务端） | `FAILED`（`failReason='NOT_FOUND'`） | `preDeducted:false` | 允许用**同一 requestId** 重试（安全，因为服务端没记录） |

> **为什么必须有这个接口**：§2.3 的崩溃补偿是**服务端主动前滚**（P99 < 20s），但用户在这 20s 内看到的是"点了没反应"。若无 `U08`，用户只能反复点抽卡按钮——虽然幂等能挡住重复扣费，但**体验是"卡住了"**，且弱网场景（原型专门做了 `retry` 页）根本没有可查询的权威状态。`U08` 把"服务端的前滚日志"变成"用户可查询的进度"，两者共用同一份数据，不增加一致性成本。
>
> **硬约束**：`U08` **只读**，绝不触发扣费或抽卡；它的实现只允许 `GET idem 键` + 解析前缀 + 命中则 `GET result 缓存`，**不允许回调 Lua**。

#### 5.2.3 记录与统计（U09~U11）

| # | 方法 | 路径 | 入参 | 出参（关键字段） | 说明 |
|---|---|---|---|---|---|
| U09 | GET | `/api/v1/draw/records` | `poolId?` `from?` `to?` `rarity?` `cursor?` `size=20` | `list[{recordId,batchId,seq,poolName,cardId,cardName,rarity,isUp,isNew,createdAt}], nextCursor, hasMore` | 抽卡记录（**游标分页**，走从库） |
| U10 | GET | `/api/v1/draw/records/{recordId}` | `recordId` | `{record, seed, algorithmVersion, pitySnapshot, poolVersion}` | 流水详情（`seed`/`pitySnapshot` 仅审计角色可见，普通用户脱敏） |
| U11 | GET | `/api/v1/draw/stats` | `poolId?` | `{totalDraws, ssrCount, srCount, rCount, avgPityForSsr, totalDiamondCost, totalTicketCost, collectRate{owned,total}, byRarity{}}` | **抽卡统计**（统计页 + 理性消费"查看统计"出口共用） |

#### 5.2.4 收集与转化（U12~U15）

| # | 方法 | 路径 | 入参 | 出参（关键字段） | 说明 |
|---|---|---|---|---|---|
| U12 | GET | `/api/v1/cards/mine` | `rarity?` `series?` `attr?` `isNew?` `sortBy=obtainedAt\|rarity\|count` `cursor?` `size=20` | `list[{cardId,name,title,rarity,series,attr,style,color,count,isNew,firstObtainedAt}], summary{total,owned,byRarity{}}` | 图鉴（含收集率） |
| U13 | GET | `/api/v1/cards/{cardId}` | | `{card, owned, count, firstObtainedAt, sources[{poolName,obtainedAt}], convertPreview:{diamond,dust}}` | 卡牌详情（`convertPreview` 驱动转化按钮文案） |
| **U14** | **POST** | **`/api/v1/cards/convert`** | `{cardId, count, requestId}` | `{diamondGain, dustGain, newCount, currency{diamond,dust}}` | **重复转化**（幂等：`requestId + cardId` 唯一键，见 3.4.1）。**新卡（count=1）不可转化** → `30009` |
| U15 | POST | `/api/v1/cards/mark-read` | `{cardIds[]}` | `{}` | 清除新卡标记（天然幂等） |

#### 5.2.5 资源域（U16~U23）★ v1.3 新增

| # | 方法 | 路径 | 入参 | 出参（关键字段） | 说明 |
|---|---|---|---|---|---|
| U16 | GET | `/api/v1/user/wallet` | | `{diamond, ticket, dust, freeToday, freeDate, drawStats{totalDraws,ssrCount,avgPity}, todayCost{diamond,ticket,dust}}` | **钱包/资源页**：四宫格 + 累计消耗 |
| U17 | GET | `/api/v1/user/currency/ledger` | `currency?` `bizType?` `cursor?` `size=20` | `list[{ledgerId,currency,currencyName,bizType,bizTypeName,changeAmount,balanceAfter,refId,remark,createdAt}], nextCursor` | **货币流水**（游标分页，`currencyName/bizTypeName` 由服务端翻译，前端不维护映射表） |
| U18 | GET | `/api/v1/user/coupons` | `status=valid\|used\|expired` | `list[{couponId,name,type,amount,expireAt,status,source}]` | **券包**（按 `expire_at` 升序，快过期置顶） |
| U19 | GET | `/api/v1/items/mine` | `itemType?` | `list[{itemId,itemType,itemRefId,name,count,expireAt,iconUrl}]` | **背包**（徽章/自选卡/头像框等，与券包区分：券包只看券） |
| U20 | GET | `/api/v1/tasks` | | `list[{taskId,group,name,desc,rewardType,rewardAmount,progress,target,completed,claimed,action}], dailyResetAt` | **任务列表**（每日/成长两组；`progress/target` 已按服务端日期计算，见 3.4.2） |
| **U21** | **POST** | **`/api/v1/tasks/{taskId}/claim`** | `{requestId}` | `{rewardType, rewardAmount, currency{diamond,ticket,dust}, claimedAt}` | **★ 领取任务奖励（必须幂等）**：唯一键 `(user_id, task_def_id, period_key)` 物理防重；未达成 → `30012`；已领取 → 返回首次结果（**不报错**，对齐幂等语义） |
| U22 | GET | `/api/v1/shop/items` | `type?` | `list[{itemId,name,desc,type,amount,priceDust,stockType,perUserLimit,boughtCount,enabled}]` | **兑换商店**（`stockType=2` 需回带 `boughtCount` 供 UI 置灰） |
| **U23** | **POST** | **`/api/v1/shop/redeem`** | `{itemId, quantity=1, requestId}` | `{orderNo, priceDustTotal, currency{dust}, item{...}}` | **★ 兑换（必须幂等）**：`requestId` 唯一键；星尘不足 → `30013`；`stockType=3/已售罄` → `30014` |

#### 5.2.6 运营内容与合规（U24~U29）★ v1.3 新增

| # | 方法 | 路径 | 入参 | 出参（关键字段） | 说明 |
|---|---|---|---|---|---|
| U24 | GET | `/api/v1/announcements` | `type?` `cursor?` `size=20` | `list[{id,type,typeName,title,summary,pin,publishAt,isRead}], unreadCount` | **公告列表**（`pin DESC, publish_at DESC`） |
| U25 | GET | `/api/v1/announcements/{id}` | `id` | `{id,type,title,body(结构化 block 数组),publishAt,version}` | **公告详情**（`body` 为服务端净化的结构化内容，非裸 HTML，见 3.4.4） |
| U26 | GET | `/api/v1/faq` | `category?` | `list[{id,q,a,order}]` | **帮助/客服**（FAQ + 客服入口配置） |
| U27 | GET | `/api/v1/compliance/status` | | `{realnameStatus:none\|pending\|verified, isMinor, dailyLimit, todayDraws, sessionDraws, warnThresholds[50,100], restUntil}` | **防沉迷与合规页** + 抽卡页前置提示的数据源（服务端权威） |
| U28 | POST | `/api/v1/compliance/realname` | `{realName, idCardNo, requestId}` | `{status, isMinor, verifiedAt}` | **实名认证**（身份证号不入业务库，仅存哈希 + 掩码；幂等 `requestId`） |
| U29 | GET | `/api/v1/share/card` | `cardId` `poolId?` | `{shareImageUrl, miniProgramCodeUrl, sharePath, title, desc}` | **分享卡片**（小程序码由后端生成，H5/App 复用同一 `sharePath`） |

#### 5.2.7 账户与鉴权（U30~U32 + A01~A03）

| # | 方法 | 路径 | 入参 | 出参（关键字段） | 说明 |
|---|---|---|---|---|---|
| U30 | GET | `/api/v1/user/profile` | | `{userId, nickname, avatar, uid, phoneMasked, badge, realnameStatus, currency{diamond,ticket,dust}, settings{theme,reduceMotion,vibration,skipDefault,sound}}` | 个人中心（一次取回设置，避免二次请求） |
| U31 | PUT | `/api/v1/user/settings` | `{theme?, reduceMotion?, vibration?, skipDefault?, sound?}` | `{settings}` | **设置/主题选择**持久化（**幂等**：整体覆盖语义） |
| U32 | GET | `/api/v1/user/pity` | `poolId?` | `[{pityGroup,poolId,totalDrawCount,sinceLastSsr,hardAt,softActive,upReady,usedCount,totalLimit,closed}]` | 保底进度（多池一次返回） |
| A01 | POST | `/api/v1/auth/login` | `{type:sms\|wechat\|password, phone?, code?, wxCode?, password?}` | `{accessToken, refreshToken, expiresIn, isNewUser, profile}` | 登录（三端统一入口，`type` 区分） |
| A02 | POST | `/api/v1/auth/refresh` | `{refreshToken}` | `{accessToken, expiresIn}` | 刷新 |
| A03 | POST | `/api/v1/auth/logout` | | `{}` | 登出（token 加入 Redis 黑名单） |

**★ 新增接口的幂等要求汇总（写操作只有 5 个，全部强制幂等）**

| 接口 | 幂等键 | 唯一约束（DB 兜底） | 重复请求的返回 |
|---|---|---|---|
| U06 抽卡 | `requestId` | `draw_batch UNIQUE(user_id, request_id)` | 返回首次结果（`code=0`，`queued:false`），非报错 |
| U14 重复转化 | `requestId + cardId` | `card_convert_log UNIQUE(user_id, request_id, card_id)` | 返回首次结果 |
| U21 任务领取 | `requestId`（辅助） | `task_claim UNIQUE(user_id, task_def_id, period_key)` | 返回首次结果 |
| U23 商店兑换 | `requestId` | `shop_order UNIQUE(user_id, request_id)` | 返回首次订单 |
| U28 实名认证 | `requestId` | — （以 `user_id` 唯一，天然幂等） | 返回当前状态 |
| U31 设置更新 | 无（全量覆盖） | — | 天然幂等 |


### 5.3 后台接口清单

| # | 方法 | 路径 | 说明 |
|---|---|---|---|
| B01 | POST | `/admin/v1/auth/login` | 账号密码 + MFA |
| B02 | GET/POST/PUT | `/admin/v1/pools` `/admin/v1/pools/{id}` | 卡池 CRUD（草稿态） |
| B03 | GET/POST/PUT | `/admin/v1/cards` `/admin/v1/cards/{id}` | 卡牌 CRUD |
| B04 | GET/POST/PUT | `/admin/v1/guarantee-rules` `/…/{id}` | 保底规则 CRUD（JSON Schema 校验） |
| B05 | POST | `/admin/v1/pools/{id}/weights` | 批量设置卡池权重（1000 张内一次性提交） |
| B06 | PUT | `/admin/v1/pools/{id}/schedule` | 排期设置（支持多时间窗） |
| B07 | POST | `/admin/v1/pools/{id}/simulate` | **规则模拟重放**：`{ruleId,version,sampleSize=100000}` → 返回出货率报表与公示概率偏差 |
| B08 | POST | `/admin/v1/pools/{id}/publish` | 发布：`{version, action:DRAFT\|GRAY\|ONLINE\|OFFLINE\|ROLLBACK, grayRatio, reason, approvalId}` |
| B09 | GET | `/admin/v1/pools/{id}/versions` | 版本历史与灰度状态 |
| B10 | GET | `/admin/v1/draw/records` | **流水查询（走 ES）**：`userId? poolId? cardId? rarity? from? to? page size` |
| B11 | GET | `/admin/v1/draw/records/{id}/replay` | **一键重放**校验（返回"一致/不一致 + 差异明细"） |
| B12 | GET | `/admin/v1/stocks` | 限量库存实时余量（Redis 汇总） |
| B13 | POST | `/admin/v1/stocks/{poolId}/{cardId}/adjust` | 库存调整（审计 + 二次审批） |
| B14 | GET | `/admin/v1/dashboard/overview` | 看板：DAU、抽卡量、ARPU、各稀有度出货率、保底触发率、收入 |
| B15 | GET | `/admin/v1/dashboard/realtime` | 实时大屏（近 1 分钟 QPS、P99、错误率、Redis/DB 水位） |
| B16 | GET | `/admin/v1/audit-logs` | 审计日志查询 |
| B17 | GET/POST/PUT | `/admin/v1/users` `/admin/v1/roles` | RBAC 用户与角色 |

### 5.4 幂等设计（三重保障）

| 层 | 手段 | 作用 |
|---|---|---|
| ① 客户端 | `shared/utils/requestId.ts` 生成 UUIDv7，**同一用户操作（点击抽卡）内固定不变**；重试复用同一 requestId；状态机保证"请求中"禁止二次提交 | 阻断绝大部分重复（连点、弱网重试） |
| ② 网关 | `X-Request-Id` 存在时，`SETNX gw:idem:{userId}:{reqId} 1 EX 30`；重复直接 429/返回 `30006` | 挡住流量级重放（成本极低） |
| ③ 服务端（**权威**） | Redis Lua 内 `SET idem:{u}:{reqId} PENDING NX PX 600000`；<br>成功 → 同 key 改为 `DONE` + SETEX 结果缓存 10min；<br>重复请求 → 返回 `DONE` 的结果 或 `30006 处理中` | 唯一真相；跨实例、跨 Pod 扩容均有效 |
| ④ 落库 | `draw_batch` 上 `UNIQUE(user_id, request_id)`；`user_card` 上 `UNIQUE(user_id, card_id)` + `ON DUPLICATE KEY UPDATE` | 最终一致性兜底：即使 MQ 重投也不会产生重复流水 |
| ⑤ 金融类接口 | 重复卡转化、后台库存调整同样强制 `requestId` | 所有"改变用户资产"的写操作一律幂等 |

> **反例警示**：绝不能用"业务参数哈希"（如 `hash(userId+poolId+times+时间戳窗口)`）做幂等键 —— 用户合法地连续抽两次十连会被误判为重复。

### 5.5 鉴权与权限

| 端 | 方案 |
|---|---|
| 用户端（全部三端） | **JWT 双 token**：`accessToken`（HS256/RS256，2h，含 `uid, deviceId, platform`）+ `refreshToken`（7d，存 Redis 可吊销）。网关本地公钥验签，**不回调 auth 服务**（省一次 RTT）。登出/封禁 → token 加入 Redis 黑名单（`jwt:black:{jti}`，TTL = 剩余有效期） |
| 后台 | JWT + **RBAC**：`admin_user → role → permission`（权限粒度到"菜单 + 按钮 + 数据范围"）。**高危操作二次确认 + MFA**（发布上线/回滚/库存调整/删除） |
| 内部服务间 | 集群内 mTLS 或内网 + `X-Internal-Token`（HMAC 签名 + 时间戳防重放） |
| 限流令牌 | 网关与 draw-service 共享 Redis 令牌桶（Lua 实现，1 次 RTT） |
| 敏感数据 | 后台流水查询的用户 ID/手机号**脱敏展示**（`138****8888`），导出需审批；`seed`/`pity_snapshot` 仅"审计员"角色可见 |

### 5.6 接口契约治理（★ Node 方案的关键优势：单一真源 zod）

**传统做法（OpenAPI yaml 手写 → 双向生成）在 Node 栈里是多余的一跳**：手写 yaml 与代码必然漂移。本方案改为**"代码即契约"**：

```
packages/shared/src/schema/*.ts   ← ★ 唯一事实源（zod schema，手写）
        │
        ├─→ 后端：NestJS Controller 用 zod pipe 校验入参
        │        （nestjs-zod 的 ZodValidationPipe，或自定义 pipe）
        │        返回类型由 z.infer<typeof Schema> 推导 → 编译期保证出参形状
        │
        ├─→ 文档：@nestjs/swagger 读取 zod → 生成 openapi/user-api.yaml
        │        （nestjs-zod 提供 createDocument，构建期产出，不手写）
        │
        ├─→ 用户端（H5/小程序/App）：packages/shared/api 直接 import schema
        │        类型 = z.infer，运行时校验 = schema.parse
        │        ★ 这是"三端一致性第五道防线"：三端不是"照着文档实现"，
        │          而是**引用同一份运行时代码**，字段名/枚举/错误码物理上不可能不一致
        │
        └─→ 后台（admin-web）：同样 import，Element Plus 表单校验规则由 schema 派生
```

| 治理项 | 做法 |
|---|---|
| 真源 | `packages/shared/src/schema/`（zod）。**禁止手写 `openapi/*.yaml`** |
| 文档产出 | 构建期 `pnpm gen:openapi` → `@nestjs/swagger` + `nestjs-zod` 生成 yaml，提交到 `openapi/` 供客户/第三方查阅 |
| 漂移检测 | CI 跑 `gen:openapi` 后 `git diff --exit-code openapi/` —— 文档与代码不一致即失败 |
| 错误码一致性 | `shared/constants/errorCode.ts` 是唯一枚举源，后端 `throw new BizException(ErrorCode.X)`，前端 `switch` 同一枚举 → **拼错即编译失败** |
| 版本策略 | URL 前缀 `/api/v1`，不兼容变更才升 v2；**新增可选字段不升版**（向后兼容红线） |
| 与前端契约测试 | Vitest 对每个 schema 做"样例数据 parse"测试；后端集成测试（supertest）用同一份 schema 断言响应 → 前后端共用一组夹具（fixtures） |

---

## 6. F. 页面与模块职责

### 6.1 用户端页面清单（uni-app，三端同一份）

> **★ 页面数量的唯一真源是原型的 `prototype/js/data.js` 的 `PAGES` 数组（29 条）**。v1.2 这里只有 11 个页面，与实际产品差了 18 个（缺背包、商店、任务、钱包、流水、券包、公告、统计、主题、帮助、防沉迷、实名、分享、启动、批次、弱网补单等）。v1.3 按原型逐条补齐并翻译成工程语言。**分级沿用原型的 P0/P1：P0 = 17 个，P1 = 12 个**（P0 必须首发上线，P1 首发可先露出入口+空态）。
>
> **路由域与分包边界一致**：`pages/{domain}/` 目录即分包根目录，"域内必须常驻主包的页面"所在的域**整域进主包**（避免 uni-app"一个目录不能拆到两个包"的硬限制）。主包判定标准只有三条：**① tabBar 四页 ② 首屏链路（启动→登录→卡池→详情） ③ 合规必须一键直达（概率公示/防沉迷/实名）**。**P0 并不等于"必须进主包"**（如钱包是 P0 但在 resource 分包，靠预下载解决）。

#### 6.1.1 账户域（2 页）

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 1 | **启动页** | `pages/splash/index` | 主包 | P0 | Logo + 首次进入协议勾选 + 聚合初始化（主题清单/置顶公告/合规开关）+ 登录态检测后跳转 | `appStore.bootstrap`（本地缓存 24h） | U01, A02 | 小程序无启动图（用页面内 logo）；App 用原生启动图（`manifest` 配 splash）；H5 桌面居中卡片 |
| 2 | **登录** | `pages/login/index` | 主包 | P0 | 三端差异化登录（`LoginAdapter`）+ 游客态合并提示 | `userStore` | A01~A03 | H5：手机号+验证码 / 微信网页授权；小程序：`uni.login` 换 openid；App：手机号 + 微信/Apple 三方 |

#### 6.1.2 卡池域（2 页）— 路由 `pages/pool/*`

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 3 | **卡池列表（首页）** | `pages/pool/index` | 主包 | P0 | 在售/预告/已结束/已关闭四分组；顶部货币条（钻石/券/星尘）；活动 banner；保底入口 | `poolStore.pools[]`、`userStore.wallet` | U02, U30, U32 | H5 桌面：双列卡片网格 + 顶部横向导航（7 项）；H5 移动/小程序/App：单列 + 底部 4 tab（卡池/图鉴/背包/我的） |
| 4 | **卡池详情** | `pages/pool/detail` | 主包 | P0 | UP 卡展示、概率公示入口、单抽/十连按钮、保底进度条、倒计时、`hasFree`/`totalLimit` 提示 | `poolStore.current`、`drawStore.pending`、`complianceStore.caps` | U03, U04, U32 | H5 桌面：左信息 / 右抽卡区双栏；确认弹窗支持 `Enter` 确认 / `Esc` 取消；小程序：胶囊避让 + 分享按钮；iOS 小程序**不渲染钻石支付按钮**（见 6.5 第 21 项） |

#### 6.1.3 抽卡域（3 页）— 路由 `pages/draw/*`，**独立分包 `draw`**

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 5 | **抽卡演出** | `pages/draw/index` | 分包 `draw` | P0 | 抽卡动画演出（SSR 前置 1100ms 铺垫）、确认消耗、扣费请求 | `drawFlowMachine`（`validating→requesting`） | U06 | 时长来自 design-tokens（SSR 900 / SR 550 / R 320ms）；小程序禁长 `rAF` 任务；App 可加震动（可关） |
| 6 | **结果总览** | `pages/draw/result` | 分包 `draw` | P0 | 十连逐张翻牌、稀有度光效、新卡标记、跳过/继续、失败重试 | `drawStore.lastResult`、`drawStore.revealIndex` | U06, U07 | H5 桌面 5×2 网格，移动/小程序/App 3×4；翻牌并发上限 3（低端机） |
| 7 | **弱网补单/回查** | `pages/draw/retry` | 分包 `draw` | P0 | 展示"请求号 / 卡池名 / 已预扣 xxx"；`重试` 或 `回查结果`；指数退避轮询 U08 | `drawStore.pendingRequest{requestId,poolId,times,preDeductAmount}` | **U08**, U06 | 三端一致（原型已有此页）；小程序页面栈用 `redirectTo` 防叠加 |

#### 6.1.4 记录域（3 页）— 路由 `pages/history/*`，分包 `history`

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 8 | **抽卡记录** | `pages/history/index` | 分包 `history` | P0 | 游标分页列表、按卡池/稀有度筛选、批次聚合 | `historyStore` | U09 | 三端一致；小程序长列表用 `scroll-view` + 虚拟列表 |
| 9 | **批次详情** | `pages/history/batch` | 分包 `history` | P0 | 一次十连的完整结果、时间、消耗、保底变化 | 路由参数 + 局部请求 | U07 | 三端一致 |
| 10 | **抽卡统计** | `pages/history/stats` | 分包 `history` | P1 | 总抽数 / 5 星数量 / 5 星平均垫抽 / 累计消耗 / 收集率 / 趋势示意 | `statsStore` | U11 | 图表用 ECharts 还是 canvas 2D：H5 用 ECharts，小程序用 canvas 2D（同层渲染）；App 同小程序 |

#### 6.1.5 收集域（4 页）— 路由 `pages/collection/*`，**整域主包**（图鉴/背包是 tabBar 页）

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 11 | **图鉴** | `pages/collection/index` | 主包 | P0 | 已获得网格、稀有度/系列/属性筛选、排序、收集率、新卡标记 | `collectionStore` | U12, U15 | tabBar 第 2 项；H5 桌面网格列数随断点 3→5 |
| 12 | **卡牌详情** | `pages/collection/detail` | 主包 | P0 | 卡面（`style+color` 渲染）、称号/标语/描述、获得记录、转化入口 | `collectionStore.current` | U13 | 卡面组件 `CardFace` 三端同一实现（CSS/SVG，禁 canvas 画字） |
| 13 | **背包** | `pages/collection/bag` | 主包 | P1 | 徽章/自选卡/头像框等道具，按类型分组 | `itemStore` | U19 | tabBar 第 3 项；三端一致 |
| 14 | **重复转化** | `pages/collection/convert` | 主包 | P0 | 选择重复卡 → 展示 `5→88钻+20星尘 / 4→16+5 / 3→4+1` → 确认转化 | `collectionStore.duplicates` | U13, U14 | 三端一致；**新卡（count=1）按钮置灰**，文案"首次获得不可转化" |

#### 6.1.6 资源域（7 页）— 路由 `pages/resource/*`，分包 `resource`

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 15 | **兑换商店** | `pages/resource/shop` | 分包 `resource` | P1 | 5 个商品（券/徽章/自选卡/皮肤），星尘计价，`不限/每账号 1/未开放` 三态 | `shopStore` | U22, U23 | 三端一致 |
| 16 | **钱包/资源** | `pages/resource/wallet` | 分包 `resource` | P0 | 四宫格（钻石/券/星尘/今日免费）+ 累计消耗 + "关于充值"说明 | `userStore.wallet` | U16 | iOS 小程序**不展示钻石购买引导**，仅展示余额 |
| 17 | **货币流水** | `pages/resource/ledger` | 分包 `resource` | P1 | 三币种流水，按币种/业务类型筛选，游标分页 | `ledgerStore` | U17 | 三端一致 |
| 18 | **任务/免费抽** | `pages/resource/tasks` | 分包 `resource` | P1 | 每日 3 项 + 成长 3 项；`去完成`/`领取` 双态；进度条 | `taskStore` | U20, U21 | 三端一致；领取成功用轻提示（不弹全屏） |
| 19 | **券包** | `pages/resource/tickets` | 分包 `resource` | P1 | 抽卡券列表，按过期时间升序，过期置灰 | `couponStore` | U18 | 三端一致 |
| 20 | **公告/活动** | `pages/resource/news` | 分包 `resource` | P1 | 公告列表（`version/notice/event/compliance` 四类 + 置顶） | `newsStore` | U24 | 三端一致 |
| 21 | **公告详情** | `pages/resource/news-detail` | 分包 `resource` | P1 | 富文本正文（服务端净化后的 block 数组） | 路由参数 + 局部请求 | U25 | 小程序用 `rich-text`（禁裸 HTML 透传） |

#### 6.1.7 合规域（4 页）— 路由 `pages/compliance/*`，**整域主包**（必须任何时刻可直达）

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 22 | **概率公示** | `pages/compliance/odds` | 主包 | P0 | 稀有度概率表（基础/综合/保底说明）+ UP 权重 + 规则版本与生效时间 + 仿真口径 | 无状态（纯渲染） | U05 | 三端同一 `RateTable` 组件；**页面底部标注"数据由服务端下发，本页仅展示，不做前端计算"** |
| 23 | **帮助/客服** | `pages/compliance/help` | 主包 | P1 | 7 条 FAQ + 客服入口（小程序客服会话 / H5 在线客服 / App 客服） | `faqStore` | U26 | 客服通道走 `CSAdapter`：小程序 `button open-type="contact"`；H5 挂第三方；App 原生 |
| 24 | **防沉迷与合规** | `pages/compliance/compliance` | 主包 | P0 | 实名状态、今日已抽/上限、未成年限额、理性消费说明、概率公示入口 | `complianceStore` | U27 | 三端一致 |
| 25 | **实名认证** | `pages/compliance/realname` | 主包 | P1 | 姓名 + 身份证号，提交后回显脱敏结果 | `complianceStore` | U27, U28 | 三端一致；**身份证号明文不落业务库**（仅哈希+掩码） |

#### 6.1.8 我的域（3 页）— 路由 `pages/mine/*`

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 26 | **个人中心** | `pages/mine/index` | 主包 | P0 | 头像/昵称/UID、余额、抽卡统计摘要、功能入口矩阵（任务/商店/券包/记录/公告/合规/设置/主题/帮助） | `userStore` | U30, U11 | tabBar 第 4 项；H5 桌面改为顶部导航直接铺开，无 tab |
| 27 | **设置** | `pages/mine/settings` | 主包 | P1 | 减少动效/震动/默认跳过演出/音效/弱网模拟（仅测试环境） | `settingsStore` | U30, U31 | 弱网模拟开关**仅非生产环境渲染** |
| 28 | **主题选择** | `pages/mine/themes` | 主包 | P0 | 7 套主题预览卡（色板三色 swatch）+ 即时切换 + 持久化 | `settingsStore.themeId` | U01, U31 | **小程序：根 view `:class="'theme-'+themeId"`**（见 1.6.2）；H5/App 同机制 |

#### 6.1.9 运营域（1 页）— 路由 `pages/resource/share`

| # | 页面 | 路由 | 分包 | 级别 | 职责 | 页面状态 | 依赖接口 | 三端差异 |
|---|---|---|---|---|---|---|---|---|
| 29 | **分享卡片** | `pages/resource/share` | 分包 `resource` | P1 | 生成分享图（含卡面 + 稀有度 + 口号）+ 小程序码 | `shareStore` | U29 | 小程序 `onShareAppMessage`/`onShareTimeline`；H5 Web Share API + 复制链接；App 原生分享 |

**页面汇总（与原型 `PAGES` 逐条核对）**

| 维度 | 数量 | 明细 |
|---|---|---|
| 总页面 | **29** | 见上表 1~29 |
| P0 / P1 | **17 / 12** | P1：统计、背包、商店、流水、任务、券包、公告、公告详情、设置、帮助、实名、分享 |
| 主包 / 分包 | **15 / 14** | 主包：splash, login, pool×2, collection×4, compliance×4, mine×3；分包 `draw` 3 / `history` 3 / `resource` 8 |
| 路由域 | 7 | `pool` / `draw` / `history` / `collection` / `resource` / `compliance` / `mine`（+ 顶层 `splash`、`login`） |
| 强制幂等写接口 | 5 | U06 抽卡、U14 转化、U21 任务领取、U23 兑换、U28 实名 |

**关键页面状态定义（结果页 / 弱网页，共享状态机投影）**

```
drawFlowMachine: idle → validating → requesting → revealing → settling → done
                                          ↘ pending(弱网/超时) → retry(回查) → revealing
                                          ↘ error(retryable|fatal)
```
- `revealing` 驱动逐张翻牌：`revealIndex` 由状态机按 `rarityEffect` 时长推进（SSR 900ms / SR 550ms / R 320ms，SSR 前额外 1100ms 铺垫），**节奏参数来自 design-tokens**，三端一致
- `pending` 是 v1.3 新增状态：请求超时或网络失败时**不判失败**，进入 `pending` 并跳「弱网补单/回查」页轮询 **U08**；只有 U08 返回 `FAILED` 才进 `error`
- `error.retryable=true` → 展示"重试"，**复用同一 requestId**（幂等保证不重复扣费）
- 结果页不可用 `navigateTo` 返回（避免重复支付）→ 用 `redirectTo` 回卡池详情

### 6.2 后台页面清单（admin-web）

| # | 页面 | 职责 | 权限点 | 依赖接口 |
|---|---|---|---|---|
| B-P1 | 登录 | 账号密码 + MFA | — | B01 |
| B-P2 | 数据看板 | DAU/抽卡量/收入/出货率/保底触发率、实时大屏 | `dashboard:view` | B14, B15 |
| B-P3 | 卡池管理 | 列表、草稿编辑、复制卡池、上下架、灰度 | `pool:read/write/publish` | B02, B06, B08, B09 |
| B-P4 | 卡池编辑（多 Tab） | 基础信息 / 卡牌与权重 / 保底规则 / 排期 / 预览 | `pool:write` | B02, B04, B05 |
| B-P5 | 卡牌库 | 卡牌 CRUD、批量导入（Excel）、素材管理 | `card:read/write` | B03 |
| B-P6 | 保底规则 | JSON 结构化的可视化编辑器（非裸 JSON）、Schema 校验、模板库 | `rule:read/write` | B04 |
| B-P7 | 发布与灰度 | 发布单、灰度比例、审批流、rollback、影响预览 | `pool:publish` + 审批 | B08, B07 |
| B-P8 | 规则模拟 | 用指定版本规则跑 N 万次模拟，展示出货率/保底分布/公示偏差 | `rule:simulate` | B07 |
| B-P9 | 抽卡流水查询 | 多条件查询（ES）、详情、**一键重放校验**、导出（审批） | `record:read` / `record:replay` | B10, B11 |
| B-P10 | 限量库存 | 实时余量、预警、调整（二次审批） | `stock:read/adjust` | B12, B13 |
| B-P11 | 用户与角色 | RBAC 管理 | `system:admin` | B17 |
| B-P12 | 审计日志 | 全量操作留痕查询、diff 查看 | `audit:read` | B16 |

**后台的技术要点**

| 关注点 | 方案 |
|---|---|
| 表格性能 | Element Plus `el-table` + 虚拟滚动（`el-table-v2`）；万级数据不卡 |
| 表单复杂校验 | `shared/validate` 的 zod schema 在浏览器端复用，提交前后端同规则校验 |
| 保底规则编辑 | **不用裸 JSON 编辑器**：结构化表单（数字输入 + 动态增删稀有度行）+ 实时预览"第 1~100 抽概率曲线"图（ECharts）+ Schema 校验错误定位 |
| 高危操作 | 发布/回滚/库存调整：二次确认弹窗输入 `reason` + MFA 验证码 + 服务端二次审批（不同人） |
| 变更对比 | 任意两版本 diff 视图（JSON diff，高亮卡牌权重/保底参数变化） |
| 权限路由 | 动态路由（后端下发 `permissions[]`）+ 按钮级 `v-permission` 指令 |

### 6.3 模块职责边界

| 模块 | 必须做 | 禁止做 |
|---|---|---|
| `packages/shared/types` | DTO、领域枚举、错误码 | 业务逻辑、IO |
| `packages/shared/api` | 请求路径、参数、序列化、返回类型 | 直接 import axios/uni.request（必须注入 `HttpClient`） |
| `packages/shared/domain` | 纯函数：稀有度排序、十连结果排序策略、重复卡转化收益计算、保底进度文案生成 | 访问全局状态、访问平台 API |
| `packages/shared/machine` | 抽卡流程状态机（状态、转移、超时、重试策略） | 渲染、网络请求（由宿主注入副作用执行器） |
| `packages/shared/validate` | zod schema（前后端共用） | 平台相关校验（如文件大小） |
| `packages/design-tokens` | 唯一视觉常量源 + 构建产物 | 组件实现 |
| `packages/platform` | 平台能力接口 + 三端实现 + **唯一的条件编译位置** | 包含业务语义 |
| `packages/ui` | 三端共用原子/业务组件（只依赖 tokens + platform） | 直接调用 API、读写 Pinia |
| `packages/ui/business/CardArt` | **★ 卡面的唯一对外组件（D12）**：`image` 有值→`<image>`；空/失败→`CardPlaceholder`；两者共用外框（稀有度边框、星级、光效、新卡角标） | 在页面里自己拼卡面、自己判空图、自己写 `<image>` |
| `packages/ui/business/CardPlaceholder` | 按 `style` + `color` 生成**与题材无关的几何占位卡面**（矢量、零请求、单卡 DOM ≤20 节点） | 含任何可识别物体轮廓（车/人/logo）、位图、`canvas` 绘字、读接口 |
| `packages/api-mock` | **★ M0 期的唯一数据源（D13）**：① **直接实现 5.2 那套 zod schema 的返回类型**（`z.infer`，不是手写 interface）② 抽卡 handler **复用 `shared/domain` 的真实保底逻辑**（保底推进/十连约束/UP 大保底/总次数上限）③ 按接口路径 1:1 路由，违约路径直接抛错 | **改页面代码来适配 mock**；用 `Math.random()` 糊一个结果绕过保底；在 mock 里发明 schema 之外的新字段 |
| `apps/user-uniapp` | 页面编排、Pinia store、动画实现、分包配置 | 在页面里写 `#ifdef`、写视觉硬编码、写概率计算、直接引 `CardPlaceholder`/裸 `<image>` |
| `apps/admin-web` | 后台页面、表格/表单、权限、审批交互 | 复用用户端页面组件 |
| `apps/server/*` | 服务端一切 | 把概率计算下放到客户端 |

> **D13 的硬约束（一句话可判定）**：**"接后端"这件事，只允许改一个开关**。`packages/api-mock/src/server.ts` 通过 `platform/adapters/request.ts` 的拦截器接入：`VITE_USE_MOCK=1` 时所有 `/api/v1/*` 请求走 handler，`=0` 时走真实 `uni.request`。**页面、store、组件一行都不改**。若接后端需要改页面 → 说明 mock 的返回结构与 zod schema 不一致，属于返工，必须当场改 mock 而不是改页面。
>
> **为什么抽卡 mock 不能"随机糊弄"**：M0 的验收对象就是"壳子能不能走查交互"。若 mock 用 `Math.random()` 直接给结果，那么 ① 保底进度条永远不动（`sinceLastSsr` 无意义）；② 十连保底（第 10 抽必出 4★）无法验证；③ UP 大保底（歪→下次必 UP）无法验证；④ 新手池 50 次上限点不到关闭态；⑤ 弱网回查（`PENDING→DONE`）没有真实状态机可回放。**这 5 个恰好是产品经理走查时最先点的 5 件事**。所以 mock 的 `draw.ts` 必须 `import` shared 里的保底纯函数，用**固定 seed 的确定性伪随机**，并支持"强制构造场景"的调试参数（如 `?force=ten-pity`）。


### 6.4 包体与分包策略（小程序硬约束，v1.3 按 29 页重算）

**约束回顾**：微信小程序**主包 ≤ 2MB、总包 ≤ 20MB**（单包也 ≤ 2MB）。分包数量不设上限，但**分包根目录即路由域目录**（一个目录不能拆到两个包）。

| 包 | 页面（数量） | 结构 | 体积预算 |
|---|---|---|---|
| **主包** | splash, login, pool/index, pool/detail, collection/index, collection/detail, collection/bag, collection/convert, compliance/odds, compliance/help, compliance/compliance, compliance/realname, mine/index, mine/settings, mine/themes（**15 页**） | 框架运行时 + `packages/ui` base 组件 + tokens.css（7 主题，约 18KB gz）+ tabBar 图标（SVG 内联）+ 15 页代码 | **≤ 1.8MB**（限额 2MB，留 200KB 余量） |
| 分包 `draw` | draw/index, draw/result, draw/retry（**3 页**） | 抽卡演出 + 翻牌动画 + 稀有度光效（**纯 CSS，不放大图**） | ≤ 0.8MB |
| 分包 `history` | history/index, history/batch, history/stats（**3 页**） | 列表 + 虚拟滚动 + canvas 2D 图表（不引 ECharts 整包，按需抽 `echarts/core`） | ≤ 0.6MB |
| 分包 `resource` | shop, wallet, ledger, tasks, tickets, news, news-detail, share（**8 页**） | 8 个轻页面 + 表单/列表组件 | ≤ 0.9MB |
| **卡面/立绘图片** | 全 29 页 | **不进包**，全走 CDN（`https://cdn…/cards/{hash}@2x.webp`），本地仅骨架占位；卡面本身由 `style+color` 程序化渲染（无图片） | **0** |

**汇总与余量**

| 指标 | 数值 |
|---|---|
| 主包 | 约 **1.5~1.8MB**（≤2MB ✅） |
| 全部包合计 | 约 **3.8~4.2MB**（≤20MB，**余量 16MB** 留给后续运营素材与活动页） ✅ |
| 单个分包 | 最大 0.9MB（≤2MB ✅） |
| 首屏 JS（H5） | 目标 < 200KB(gz)：主包只含 5 个首屏链路页，`mine/compliance` 域页面按需 `import()` |

**分包预下载（`preloadRule`）—— 让"分包"不被用户感知**

| 触发页 | 预下载 | 理由 |
|---|---|---|
| `pages/pool/index`（首页，进入即触发） | `draw` + `resource` | 首页点"抽卡"→ 立刻要 `draw`；点货币条 → 要 `resource/wallet`。预下载在 WiFi 下自动、4G 下按 `network: 'all'` 配置权衡 |
| `pages/mine/index`（我的） | `resource` | 我的页是资源域的入口枢纽（任务/商店/券包/流水/公告） |
| `pages/collection/index`（图鉴） | `history` | 图鉴 → 记录 是高频路径 |

> **为什么"背包/图鉴"必须在主包**：它们是 tabBar 页。小程序 tabBar 页**不允许放在分包**（`tabBar.list` 只能指向主包页面），这是硬约束不是选择。因此 `collection` 域整域（4 页）进主包；`compliance` 域整域（4 页）进主包则是因为**概率公示与防沉迷必须"任何时刻一键直达"**（合规要求），若放分包则首次进入会有几百毫秒白屏——这在监管体验上是不可接受的。这 4 页全是文字，**包体成本接近 0**（文案由 U05/U26/U27 接口下发）。
>
> **P0 不等于主包**：29 页里 17 个 P0，主包只放 15 页。判定标准见 6.1 开头三条（tabBar / 首屏链路 / 合规直达），其余 P0（如钱包、批次详情、抽卡演出）靠分包 + 预下载解决，**首屏体积优先于"少一次分包跳转"**。

**App 端**：不受分包限制，但**沿用同一分包结构**——理由不是省体积，而是保证"页面归属与路由域"在三端完全一致（否则三端 E2E 脚本要维护三套路径）。


### 6.5 ★ 三端适配清单

| # | 能力项 | Web（H5 移动浏览器） | Web（PC 桌面浏览器） | 微信小程序 | App（Android/iOS） | 收敛点（抽象层 / 条件编译位置） |
|---|---|---|---|---|---|---|
| 1 | **布局** | 单列全宽，`rpx` 为主 | 居中最大宽 **1120px**，断点 `≥1024` 启用双栏（左卡池信息 / 右抽卡区） | 同 H5 | 同 H5 | `ui/useLayout()` 返回 `{breakpoint, contentWidth, cols}`；`platform/adapters/layout.ts` |
| 2 | **安全区** | `padding-bottom: env(safe-area-inset-bottom)` | 不需要 | 自定义导航需自行计算状态栏高度 `uni.getWindowInfo().statusBarHeight` | 同小程序 + iOS 底部 Home Indicator | `ui/base/SafeArea.vue` 统一处理；**页面禁止手写 safe-area** |
| 3 | **滚动容器** | 原生 `body` 滚动 | 原生滚动 + 自定义滚动条 | **必须用 `scroll-view`**（页面根节点 `100vh + overflow:hidden` 在小程序失效；下拉刷新需 `enablePullDownRefresh`） | 同小程序 | `ui/base/ScrollContainer.vue`，内部 `#ifdef MP` 切换 |
| 4 | **动画性能** | CSS `transform/opacity`，GPU 合成 | 同 | 复杂逐帧动画受限：避免 `requestAnimationFrame` 长任务；canvas 2D 用 `type="2d"`（同层渲染）；**不支持 SVG SMIL** | 同小程序（App 相对好） | `platform/adapters/animation.ts`：`playReveal(el, opts)` 三端各自实现；tokens 提供统一时长 |
| 5 | **包体/分包** | 不限制，首屏 JS 目标 <200KB(gz) | 同 | **主包 ≤2MB，总 ≤20MB，必须分包** | 不限（沿用分包） | `pages.json` + `manifest.json` 的 `optimization.subPackages` |
| 6 | **图片资源** | WebP + `srcset` + 懒加载 | 同 + 鼠标 hover 预加载 | 小图（<40KB）可 base64 内联；CDN 域名需在后台配置 downloadFile 白名单 | 同小程序 | `ui/base/Image.vue` 封装 `mode/lazyLoad/webp` |
| 7 | **手势交互** | `touchstart/move/end`；`hover` 用 `@media (hover:hover)` | 鼠标 hover/右键不作业务；滚轮；拖拽 | `catchtouchmove` 阻止穿透；长按识别需 `longpress` | 同小程序 + 原生返回手势需拦截（iOS 侧滑） | `platform/adapters/gesture.ts` |
| 8 | **导航栏** | 浏览器地址栏，页面内自绘 | 页面内自绘（含面包屑） | **建议自定义导航**（`navigationStyle: custom`）以保三端视觉一致，需自算状态栏高度与胶囊按钮避让 | 自定义导航 | `ui/base/NavBar.vue` + `getMenuButtonBoundingClientRect()`（仅 MP） |
| 9 | **分享** | Web Share API（支持时）+ 复制链接兜底 | 复制链接 + 二维码 | `onShareAppMessage` / `onShareTimeline`（分享到群/朋友圈） | 原生分享 SDK（微信/系统） | `platform/adapters/share.ts`：`share({title,path,imageUrl})` |
| 10 | **登录** | 手机号+短信验证码 / 微信网页授权（H5 内） | 同 H5 + 账号密码（可选） | `uni.login` → `code` → 后端换 `openid/unionid` | 手机号+验证码 + 第三方 SDK（微信/Apple） | `platform/adapters/login.ts`：`login(type)` → 统一返回 token |
| 11 | **存储** | `localStorage`（5MB，注意隐私模式抛错→ try/catch 降级内存） | 同 | `uni.setStorageSync`（单 key ≤1MB，总 ≤10MB，**超限会静默失败**） | 同小程序 | `platform/adapters/storage.ts`；shared 层只调 `storage.get/set` |
| 12 | **网络请求** | axios（带拦截器） | 同 | `uni.request`（**域名必须备案 + 后台配置白名单**；并发上限 10） | 同小程序 | `platform/adapters/request.ts`；统一超时 8s、重试 1 次（仅 GET） |
| 13 | **埋点** | `navigator.sendBeacon` / fetch 批量 | 同 | `uni.request` 批量上报（页面卸载时 `onHide` 立即 flush） | 同小程序 | `platform/adapters/tracker.ts`；事件名集中在 `shared/constants/events.ts` |
| 14 | **返回栈** | `history.back()`，支持深链 | 同 | **页面栈最多 10 层**；结果页必须 `redirectTo`；tabBar 页用 `switchTab` | 同小程序 + Android 物理返回键 | `platform/adapters/router.ts`：`back()/replace()/to()` |
| 15 | **支付** | 微信 H5 支付 / 支付宝 | 扫码支付 | 微信支付（**iOS 端小程序禁止虚拟支付**） | iOS 必须 IAP（StoreKit）；Android 走微信/支付宝 SDK | `platform/adapters/pay.ts` 的 `getPayCapabilities()`；**具体能力矩阵见第 21 项** |
| 16 | **字体** | 系统字体栈，禁自定义大字体文件 | 同 | 不支持 `@font-face` 远程字体（可用 base64 小字体） | 支持 | tokens 只定义 `font-family` 栈 |
| 17 | **键盘** | 自动，`input` 聚焦滚动 | 同 | `adjust-position` 需配置；键盘弹起遮挡需 `cursor-spacing` | 同小程序 | 表单组件内统一处理 |
| 18 | **震动反馈** | `navigator.vibrate`（部分支持） | 忽略 | `uni.vibrateShort` | 同小程序（iOS 需 Taptic） | `platform/adapters/haptics.ts`（抽卡出 SSR 时触发，可配置关闭） |
| 19 | **深链/二维码** | URL 路由直入 | 同 | 小程序码（需后端生成 `wxacode`） | Universal Link / Scheme | 运营侧能力，M3+ |
| 20 | **调试** | Chrome DevTools | 同 | 微信开发者工具 + 真机调试（vConsole） | HBuilderX 真机 + 原生日志 | 各自工具链，CI 不覆盖真机 |
| **21** | **★ 支付能力矩阵（v1.3 新增）** | 免费/券/钻石 **全部可用** | 同 H5 移动 | Android=全可用；**iOS=仅免费+券** | Android=全可用；iOS=免费+券+IAP 钻石 | **`platform/adapters/pay.ts` 的 `getPayCapabilities()`；UI 按能力渲染，服务端二次拦截（4.6）** |

#### 6.5.1 ★ 支付能力矩阵（第 21 项展开）

原型已经把"iOS 小程序不能卖虚拟币"做成**真实的 UI 行为**，而不是一句注释：`js/app.js:111-113` 的 `canUseDiamond(c) { return !(c.iosMP); }` 直接决定确认弹窗里**是否渲染钻石按钮**；`js/pages.js:109`、`147` 还会插入红色警示条。v1.3 把这套行为固化成**能力矩阵**，作为唯一的判定入口。

**`getPayCapabilities()` 的返回契约**

```ts
// packages/platform/adapters/pay.ts —— 唯一允许出现 #ifdef 的地方
export interface PayCapabilities {
  free: boolean     // 每日免费单抽
  ticket: boolean   // 抽卡券
  diamond: boolean  // 钻石（虚拟币）
}
export function getPayCapabilities(): PayCapabilities
```

| 端 | `free` | `ticket` | `diamond` | 依据 |
|---|---|---|---|---|
| H5（PC 桌面浏览器） | ✅ | ✅ | ✅ | 无平台限制 |
| H5（移动浏览器） | ✅ | ✅ | ✅ | 同上 |
| 微信小程序 · **Android** | ✅ | ✅ | ✅ | 允许虚拟支付 |
| 微信小程序 · **iOS** | ✅ | ✅ | **❌** | **微信平台规则：iOS 端小程序禁止虚拟支付，且不得引导至外部支付**（对应 D4 已确认口径） |
| App · Android | ✅ | ✅ | ✅ | 微信/支付宝 SDK |
| App · iOS | ✅ | ✅ | ✅（**经 IAP**） | Apple 3.1.1：消耗型虚拟币必须走 StoreKit |

**实现铁律（三条，任一违反即打回）**

| # | 规则 | 反例（禁止） |
|---|---|---|
| 1 | **UI 只渲染 `capabilities` 为 true 的支付方式**（`v-if`，不是 `v-show` / `display:none`） | ❌ 渲染出来再用 CSS 隐藏 —— DOM 里存在即可被改包/调试工具打开，等于没拦 |
| 2 | **确认弹窗的"可用支付方式"完全由矩阵推导**：`可用集合 = [free?, ticket?, diamond?].filter(Boolean)`，默认选中项 = `free > ticket > diamond` 中第一个可用项（与 4.6 的服务端优先级一致） | ❌ 在页面里写 `if (isIOS) { … } else { … }` —— 用一次就要写 N 次，且必然漏 |
| 3 | **`#ifdef MP-WEIXIN` 只能出现在 `packages/platform/adapters/pay.ts`**，业务页面一律通过 `getPayCapabilities()` 取值；ESLint 自定义规则 `no-conditional-compile` 强制 | ❌ 在 29 个页面里各写一份平台判断 |

**`diamond:false` 时的 UI 表现（对齐原型，逐项）**

| 位置 | 表现 |
|---|---|
| 卡池详情确认弹窗 | 只显示"免费次数"与"抽卡券"两个选项；**不渲染钻石按钮**；底部插入警示条「iOS 小程序仅可用免费次数或抽卡券」 |
| 抽卡券不足时 | 提示文案改为"抽卡券不足"，**不得出现"去充值/去看看钻石"的引导**（微信规则禁止引导外部支付） |
| 钱包页 | 钻石余额**仍展示**（用户已有资产必须可见），但**无任何购买/充值入口** |
| 抽卡接口 | 服务端按 `getPayCapabilities()`（由请求头 `platform` + `os` 判定，不由客户端参数决定）做步骤 4 拦截，绕过前端直接调也返回 `30011` |

> **为什么服务端还要再判一次**：能力矩阵的**前端作用只是"不显示"**，真正的合规边界是"服务端不接受该支付方式"。两端都做，才是"改包也绕不过去"。这与 Q2 的"公示数据服务端权威、前端零计算"是同一条原则。


---

## 7. G. 技术选型汇总表

### 7.1 服务端语言与框架（**已定档：Node.js 24 LTS + NestJS 11 + TypeScript 5.x**）

#### 7.1.1 为什么是 Node.js 24 LTS + NestJS 11

| 决策 | 内容 | 依据 |
|---|---|---|
| 运行时 | **Node.js 24 LTS** | 24 是当前 Active LTS（支持至 2028-04），含内置 `fetch`/`node:test`/权限模型；**不用 20 LTS**（2026-04 进入 Maintenance，新项目基线不选）；不用 Odd 版本（非 LTS） |
| 框架 | **NestJS 11** | 见下"为什么不用 Express/Koa/Fastify 裸写" |
| 语言 | **TypeScript 5.x `strict: true`** | 与前端同语言，`packages/shared` 的 zod schema / 类型 / 状态机**100% 复用**，这是本项目"三端一致性"最硬的一块地基 |
| HTTP 适配器 | **Fastify adapter（`@nestjs/platform-fastify`）** | NestJS 可换底层适配器；Fastify 比默认 Express 快 2~3 倍（更快的路由树 + 更省的 JSON 序列化），且自带 schema 序列化。**用 NestJS 的架构 + Fastify 的内核，两者不冲突** |

**为什么不用 Express / Koa 裸写**：抽卡系统有 8 个业务域（卡池、抽卡、图鉴、历史、用户、后台配置、发布、看板），裸写会得到一堆 `router.get(...)` 平铺，**没有 DI 就没有可测试的边界，没有拦截器就要在每个 handler 里重复写鉴权/幂等/日志/异常包装**。NestJS 提供的正是这些：模块化（`@Module`）、依赖注入（构造器注入，单测可替身）、拦截器（幂等、审计、耗时统计横切）、守卫（JWT + CASL）、管道（zod 校验）、异常过滤器（统一响应包装）。**这些不是"框架糖"，而是团队 6 人并行开发时保证代码不散架的组织手段。**

**为什么不用 Fastify 裸写**：Fastify 性能确实更好，但裸写同样缺 DI 与横切能力；而 NestJS 的 Fastify adapter 已能拿到 90% 的 Fastify 性能收益。**"用 NestJS 写结构 + 用 Fastify 跑内核"是这里的最优解**，只在极端场景（单接口 > 5 万 QPS）才考虑裸 Fastify。

#### 7.1.2 四方案对比（性能 / 生态缺口 / 招人 / 客户可接手性）

| 维度 | **Node.js 24 + NestJS 11**（选定） | C# 生态（Kestrel + Minimal API） | Java 生态（全家桶） | Go 1.22 + Gin/Kratos |
|---|---|---|---|---|
| **单 Pod 吞吐（IO 密集）** | ★★★ 混合负载 ~450~600 QPS/Pod @P99<150ms（裸单抽 1500~2500） | ★★★★★ 单 Pod 800~1200 QPS，可用多核 | ★★★★ 700~1000 QPS，JVM 预热后稳定 | ★★★★★ 2000+ QPS，内存最小 |
| **尾延迟稳定性** | ★★ 事件循环单线程，**一处同步阻塞即全线劣化**（需 2.2 的硬约束兜底） | ★★★★ 有线程池缓冲，抖动被吸收 | ★★★★ 有线程池缓冲 | ★★★★★ 无 GC 尖刺 |
| **与前端语言同源** | ★★★★★ **同是 TS**：zod schema / 类型 / 状态机 / 错误码物理共享，三端一致性第五道防线 | ★ 需代码生成桥接 | ★ 需代码生成桥接 | ★ 需代码生成桥接 |
| **分库分表生态** | ★★ **缺成熟方案**，需应用层薄路由自建（约 300 行，2.8.1 已定案） | ★★ 同样缺；EF Core 分片扩展不成熟 | ★★★★★ ShardingSphere 事实标准 | ★★ 需自建或弱三方 |
| **MQ 生态** | ★★★★ Kafka 客户端（kafkajs）一线；BullMQ 做延时任务很顺 | ★★★★ 官方/微软系客户端成熟 | ★★★★★ 官方客户端与事务消息最全 | ★★★★ 各客户端可用 |
| **抽卡/游戏业务案例** | ★★ 国内抽卡业务可参考案例少（多为 Web/工具类） | ★★ 更少 | ★★★★★ 国内游戏/电商抽卡类案例最多 | ★★★ 有（部分游戏后端） |
| **招人难度（国内）** | ★★★★ **前端/全栈人才池最大**，TS 开发者上手快 | ★★ C# 人才面窄于 Java（多为传统企业/ERP） | ★★★★★ 人才池最大，外包/驻场最易 | ★★ Go 人才贵且少 |
| **客户 IT 可接手性** | ★★★ 需 Node 运行时运维经验（现代客户普遍具备） | ★★★★ 企业 IT 熟悉 | ★★★★★ 运维体系最成熟 | ★★★ |
| **本团队契合度** | ★★★★★ **全栈 TS 团队可直接开工，前后端共用一套类型与校验** | ★★ 需重建前端协作边界 | ★★★ 需两套语言两套类型 | ★★★ |

**结论：选 Node.js 24 LTS + NestJS 11。** 核心理由**不是性能**（5000 QPS 四者都够，只是副本数不同），而是：① **与前端同语言带来的"契约物理同源"是解决三端一致性最彻底的手段**，任何代码生成方案都做不到"运行时同一份 schema"；② 团队是 TS 能力栈，人力结构不浪费；③ 招人面最宽。

**同时必须如实承认 Node 的四个短板及应对**（不粉饰）：

| 短板 | 影响 | 应对 |
|---|---|---|
| **单 Pod 吞吐低于多线程方案（C#/Java）** | 5000 QPS 需 **12~14 副本**（多线程方案只需 8~12），单月机器成本高约 30~40% | 副本数量线性扩容（2.10）；成本差异相比"两套语言两套类型"的人力成本更低 |
| **无开箱二级缓存**（无现成框架可直接用） | 击穿/失效/降级三件事都要自己写 | `libs/cache` 自建 `TwoLevelCache`（2.7 已给出 single-flight + backplane + fail-safe 三件套与验证要求） |
| **事件循环单线程阻塞风险** | 一处同步 CPU 重活 → 该 Pod 全部请求尾延迟劣化 | 2.2 的 12 条硬约束 + event loop lag 监控 + ESLint 强制 + autocannon 压测门禁 |
| **分库分表生态弱于 Java** | 无 ShardingSphere 等价物 | 2.8.1 应用层薄路由（代码量可控、SQL 可预测），M1 期即压测验证 |

### 7.2 完整选型表

| 层 | 推荐 | 一句话理由 | 风险 / 缓解 |
|---|---|---|---|
| 用户端框架 | **uni-app 3.x（Vue3 + TS + Vite）** | 唯一能"一套代码编译 H5/小程序/App"且生态成熟的方案 | 小程序能力限制需降级策略；缓解：见 6.5 清单 + 分包预算 |
| 用户端 UI | **自研 `packages/ui`（原子组件）** | 三端视觉一致性必须自己掌控；避免 UI 库在 PC 上"手机拉伸感" | 初期 15~20 组件投入；缓解：先做 base 层 9 个，业务组件随页面迭代 |
| 后台框架 | **Vite 5 + Vue3 + TS + Element Plus** | PC 表格/表单最强生态，开发效率最高 | Element Plus 视觉偏"后台"；本项目后台正需要，无风险 |
| 状态管理 | **Pinia 2** | Vue3 官方推荐，TS 支持好，支持持久化插件 | 用户端需注意小程序内存限制，避免存大列表；缓解：分页数据不常驻 |
| 请求/校验 | **axios（H5/后台）/ uni.request（小程序，经适配层）+ zod** | 前后端同一份 zod schema → 运行时同一份校验，零漂移 | zod bundle 体积（~13KB gz）；缓解：用户端可用 `zod/mini` 或只引入用到的 schema |
| 图表 | **ECharts 5（后台）/ 轻量自绘（用户端保底进度）** | 后台需要专业图表；用户端避免引入大库 | 用户端严禁引入 ECharts（包体） |
| **服务端运行时** | **Node.js 24 LTS** | 当前 Active LTS（至 2028-04），非 EOL 基线 | 升级节奏；缓解：跟 LTS 走，每 2 年一次大版本，docker 基础镜像锁定 |
| **服务端框架** | **NestJS 11 + `@nestjs/platform-fastify`** | DI + 模块化 + 拦截器/守卫/管道，团队并行不散架；Fastify 内核保性能 | Nest 抽象层开销约 5~10%；缓解：热路径端点可用 `@nestjs/core` 的 raw handler 绕过 |
| **分库分表** | **应用层薄路由（`libs/shard-router`）+ `mysql2` 手写 SQL + 表名后缀** | 热路径 SQL 完全可控可预测；Node 无 ShardingSphere 等价物 | 分片规则需自建与单测；缓解：2.8.1 已定案，M1 压测验证，扩至 128 片方案后补 |
| **冷路径 ORM** | **Kysely（推荐）或 Prisma（二选一）** | 后台 CRUD 强类型 + 迁移工具；**只用于不分片库表** | 严禁用于分片热路径（见 2.8.1） |
| **缓存（L1）** | **`lru-cache` 11.x** | 纯进程内 LRU，TTL/max/stale 支持完善 | 只提供 LRU；击穿/失效需自建（2.7） |
| **缓存（L2）** | **Redis 7.x Cluster（3 主 3 从）** | 抽卡原子性核心；Cluster 支持水平扩 | Lua 长脚本阻塞；缓解：脚本 ≤2ms + `lua-time-limit` 告警 |
| **Redis 客户端** | **ioredis 5.x** | Cluster/哨兵/pipeline/`defineCommand` 全支持，Node 生态事实标准 | 连接池必须单例（2.2）；key 必须显式传（2.3） |
| **数据库** | **MySQL 8.0（InnoDB，8 库）** | 事务/生态/运维成熟 | 单表增长；缓解：64 分表 + 90 天热数据 + 归档 |
| **DB 驱动** | **`mysql2` 3.x（Promise API + 连接池 + 预编译）** | 热路径唯一驱动，`execute()` 走服务端预编译语句 | 注意 `connectionLimit` 与 `queueLimit`（2.9）；禁用字符串拼接 SQL |
| **搜索/分析** | **Elasticsearch 8.x** | 运营后台时间维度查询、日志检索 | 运维成本；缓解：单集群双用途（业务索引 + 日志），或用 ClickHouse 替代分析部分 |
| **消息队列（主）** | **Kafka 3.x + `kafkajs` 2.x** | 抽卡流水高吞吐落库；客户端为 Node 生态一线（纯 JS、活跃维护、支持幂等生产者与手动提交） | 运维相对重；缓解：3 Broker 起步（2.10），K8s 部署 + `kafka-ui` 监控 |
| **消息队列（延时/重试任务）** | **BullMQ 5.x（基于 Redis）** | 崩溃补偿扫描、对账、outbox 重投等"短任务 + 需要延时/重试/去重"的场景，比 Kafka 更贴合 | 依赖 Redis；缓解：与业务 Redis 分 DB 隔离（`db:1`），避免大 key 影响抽卡 |
| 网关 | **APISIX 3.x** | 性能强（Nginx + etcd 动态配置）、插件丰富（JWT/限流/熔断）、国内文档好 | 团队学习成本；**备选 YARP（C#）或 `@fastify/http-proxy` 自建（不推荐，缺限流熔断插件）** |
| 配置中心 | **Nacos 2.x**（仅存非敏感开关） 或 **K8s ConfigMap + 环境变量** | 主流、HTTP OpenAPI 通用（与语言无关），Node 用 `nacos` npm 包或简单 HTTP 轮询 | 单点风险；缓解：集群 3 节点；**卡池业务配置不放这里**（走 `pool_version` 表，见 3.2） |
| 服务发现 | **K8s Service + DNS**（不引入 Nacos 作为注册中心） | K8s 环境原生够用，减少组件 | — |
| 部署 | **Docker + Docker Compose（M1~M2 单机）→ K8s（M4 生产）** | 先跑通再上编排，避免早期过度工程 | K8s 运维门槛；缓解：交付 Compose 版本给客户，K8s 版本可选 |
| CI/CD | **GitHub Actions / GitLab CI + Docker 镜像 + pnpm cache** | 与仓库绑定，零额外成本 | 客户内网需私有化 → GitLab CI + Harbor |
| **可观测性-指标** | **prom-client + Prometheus + Grafana** | Node 原生直方图，暴露 event loop lag / 堆内存 / 连接池 / Redis 耗时 | 需自建；可交付告警规则模板 |
| **可观测性-日志** | **pino（结构化 JSON）+ Loki** | pino 是 Node 最快结构化日志器（低分配、异步 transport） | 检索能力弱于 ES；量级大时切 ELK |
| **可观测性-链路** | **OpenTelemetry Node SDK（`@opentelemetry/sdk-node` + `auto-instrumentations-node`）+ Jaeger/Tempo** | 自动埋 `http`/`ioredis`/`mysql2`/`kafkajs`，一次抽卡全链路可视 | 采样率需调（峰值全采样不可行）；缓解：头部采样 1% + 异常/慢请求全采样 |
| **鉴权** | **`@nestjs/jwt` + `@nestjs/passport`（JWT strategy）+ CASL（`@casl/ability`）** | JWT 双 token + 基于 Policy 的 RBAC（后台按钮级权限） | CASL 规则需集中定义；缓解：`libs/auth/abilities.ts` 单一来源 + 单测 |
| **定时任务** | **`@nestjs/schedule`（cron）用于固定周期；BullMQ repeatable jobs 用于需跨 Pod 去重的任务** | cron 简单但多副本会重复执行；需要"只跑一份"的（补偿扫描、对账）用 BullMQ | 混用需约定；缓解：写进规范——**凡是"不能重复执行"的任务一律 BullMQ** |
| 压测 | **autocannon（单接口基准）+ k6（全链路场景）** | autocannon 是 Node 原生压测器，能同时观察 event loop lag | 需独立压测机（避免与目标同机抢 CPU） |
| **服务端测试** | **Vitest（单测）+ supertest（HTTP 集成）+ Testcontainers（真实 Redis/MySQL/Kafka 容器）** | **Lua 正确性无法用 mock 验证，必须跑真实 Redis** | 容器启动慢；缓解：测试套件复用同一组容器（globalSetup） |
| 前端测试 | **Vitest（shared/ui）+ Playwright（H5/后台 E2E）+ miniprogram-automator（小程序）** | 覆盖一致性四道防线 | 小程序自动化能力有限；缓解：只做流程断言，不做像素 diff |
| 代码质量 | **ESLint 9 + Prettier + Stylelint + `@typescript-eslint/no-floating-promises`** | 强制禁硬编码色值、禁业务层条件编译、禁未处理 Promise | 自定义规则需维护；缓解：`no-await-in-loop` 等直接用现成插件 |
| 容器镜像 | **`node:24-alpine` 多阶段构建（pnpm build → 仅 prd 依赖 + dist）** | 镜像 ~150MB；非 root 用户运行；`--init` 处理信号 | alpine 的 musl 与部分原生模块不兼容；缓解：遇原生依赖改用 `node:24-slim`（Debian） |

### 7.3 关键第三方依赖（避免踩坑）

| 依赖 | 版本约束 | 用途 | 注意 |
|---|---|---|---|
| `@aichar/shared` | workspace:* | 内部包 | 必须 `changeset` 版本管理，避免三端版本错配 |
| `nestjs-zod` + `zod` | `zod ≥3.23` | 契约单一真源（校验 + 文档 + 类型） | 小程序端注意 bundle 体积，按需引入 `zod/mini`；**schema 必须放在 shared 而非后端** |
| `@nestjs/platform-fastify` | 与 `@nestjs/core` 大版本对齐（11.x） | HTTP 适配器 | 必须与 Nest 同大版本，否则 DI 生命周期异常 |
| `ioredis` | `^5.4` | Redis 客户端（Cluster + `defineCommand`） | **必须单例**；Cluster 下 key 显式传（2.3） |
| `lru-cache` | `^11` | L1 进程内缓存 | `max` 必设（否则内存无界）；`ttlAutopurge: true` 才会主动清理 |
| `mysql2` | `^3.11` | 热路径 DB 驱动 | 用 `execute()`（预编译）而非 `query()`；`decimalNumbers: true` 避免 Decimal 对象 |
| `kafkajs` | `^2.2` | Kafka 生产者/消费者 | `acks: -1` + 幂等生产者；消费端**手动提交 offset**（`eachBatchAutoResolve: false`） |
| `bullmq` | `^5` | 延时/重试任务、repeatable job | 与业务 Redis 分 `db` 隔离；`removeOnComplete` 必须设上限否则 Redis 膨胀 |
| `@nestjs/jwt` + `passport-jwt` | 11.x / 4.x | 用户端 JWT | access/refresh 双 token；`jti` 黑名单存 Redis |
| `@casl/ability` | `^6` | 后台 RBAC | 规则单点定义（`libs/auth/abilities.ts`）+ 单测 |
| `@nestjs/schedule` | 11.x | cron 定时任务 | 多副本会重复执行 → **不能重复的任务改用 BullMQ** |
| `@opentelemetry/sdk-node` + `auto-instrumentations-node` | `^0.5x` / `^0.5x` | 链路追踪 | 自动埋 `http`/`ioredis`/`mysql2`/`kafkajs`；采样率 1% + 慢请求全采 |
| `pino` + `pino-http` | `^9` | 结构化日志 | 用 `transport: pino/file` 异步写；**禁止在热路径 `console.log`** |
| `prom-client` | `^15` | 指标暴露 | 必须自建 event loop lag、连接池、Redis 耗时三个 histogram |
| `opossum` | `^8` | 熔断 | 见 2.9 |
| `p-limit` / `bottleneck` | `^6` / `^2` | 并发闸门 | 见 2.9 |
| `@testcontainers/redis` + `testcontainers` | `^10` | 集成测试真实 Redis | **Lua 只能用真实 Redis 验证，mock 无效**；用 `globalSetup` 复用容器 |
| `vitest` + `supertest` | `^2` / `^7` | 单测 / HTTP 集成 | Vitest 与前端同款，配置复用 |
| `autocannon` | `^7` | 单接口压测 | 与 `perf_hooks` 采样并行跑，同时观测吞吐与 event loop lag |
| `dayjs` | `^1.11` | 时间 | 比 moment 小一个数量级；注意 `timezone` 插件 |
| `miniprogram-automator` | latest | 小程序 E2E | 需 `cliPath` 指向微信开发者工具，CI 需 GUI 环境（或用 `miniprogram-ci` 做上传校验） |
| `vue-virtual-scroller` | `^2` | 后台长列表 | 与 Element Plus 表格二选一 |

---

## 8. H. 分阶段实施路线

> **以下为规划排期（目标态），不是交付记录**：实际交付范围见根 `README.md` 的「已实现 / 未实现 / 明确不做」表；本节的 M0~M4 里程碑是当时的排期估算，并未逐条交付。

> **前置条件**：第 10 章 **D1~D13 已于 2026-11-13 全部确认**（D1 = Node.js 24 LTS + NestJS 11；D11 文案选 A；D12 占位卡面 + 不绑 IP；D13 首期做全量前端壳子），本方案评审通过后即可进入 **M0**。

| 里程碑 | 主题 | 周期（估） | 关键交付物 | 验收标准（硬门禁） |
|---|---|---|---|---|
| **M0** | **全量前端壳子（D13）** | **2 周** | ① pnpm monorepo 骨架 + 三端构建打通（H5 / `build:mp-weixin` / App）+ CI（lint/test/截图 diff）<br>② `packages/design-tokens`：`tokens.base.json` + **7 套 `themes/*.json`**（`fresh` 用修订后色值，1.6.3）+ 构建产物 `tokens.css` / uni 主题 JSON / `contrast-report.md`<br>③ `packages/ui`：**21 个原子/业务组件**（清单见 `docs/02-frontend-shell-tasks.md` §2），含 `CardArt` + `CardPlaceholder` 两层卡面（D12）<br>④ `packages/api-mock`：**32+3 条接口的 mock handler**，返回结构 = 5.2 的 zod schema；抽卡 handler 复用 `shared/domain` 真实保底逻辑（固定 seed + 强制场景参数）<br>⑤ `apps/user-uniapp`：**29 页全部落地**（含空态/加载态/错误态）+ `pages.json` 分包 + `preloadRule` + Pinia 14 个 store<br>⑥ 主题切换（7 套，页面根 view `:class`，1.6.2）+ 设置持久化（本地 / mock）<br>⑦ 三端视觉回归基线（7 主题 × 3 端关键页） | ① **29 页全部可达**，无 404 / 无白屏；页面间跳转按 `02` 文档的依赖图无死链<br>② **7 套主题切换无残留硬编码色**（Stylelint 零 hex 告警 + 人工抽查 29 页）<br>③ **三端截图 diff < 0.5%**（H5 / 小程序 / App 对同一页同一主题）<br>④ **抽卡流程可完整走通**：单抽 / 十连 / 十连保底（第 10 抽必出 4★）/ UP 大保底 / 新手池 50 次关闭态 / **弱网回查**（`PENDING→DONE`）/ **理性消费拦截**（50、100 两次弹窗 + 三出口）<br>⑤ `npm run build:mp-weixin` **主包 ≤ 1.8MB**、总包 ≤ 5MB（6.4）<br>⑥ **`VITE_USE_MOCK` 一键切换**：改开关即可对接真实后端，**页面零改动**<br>⑦ 全部 mock 数据通过 zod `parse`（不通过即失败） |
| **M1** | 骨架与配置域 | 3 周 | ① pnpm monorepo + NestJS workspace + CI（lint/test/契约校验）<br>② `packages/shared/src/schema` zod 契约骨架 + `gen:openapi` 生成链路打通（zod → OpenAPI → 三端 SDK）<br>③ MySQL 全量表结构 + 初始化数据 + **应用层薄路由分片规则 + 分片路由单测**<br>④ Redis / Nacos(可选) / Kafka / Elasticsearch 本地 Docker Compose 环境<br>⑤ 后台：卡池/卡牌/权重/保底规则 CRUD + 发布（含审计）<br>⑥ 三端：monorepo 三端构建打通 + 登录（页 2）+ 卡池列表（页 3）+ 卡池详情（页 4）+ 概率公示（页 22）+ `ui/base` 9 组件 + design-tokens（1 base + 7 主题）<br>⑦ 卡池配置两级缓存（`libs/cache`：**single-flight + backplane + fail-safe 三件套**）+ 失效通道 | ① 后台能完整配置一个卡池（含保底规则）并成功发布<br>② 三端（H5/小程序/App）首页与卡池详情可拉取真实数据，**截图 diff < 0.5%**<br>③ CI 全绿，契约漂移检查生效（zod 改动未重新生成 OpenAPI 即失败）<br>④ 配置发布后 3 秒内三端全量生效<br>⑤ **`libs/cache` 集成测试通过：1000 并发同 key → 回源次数 = 1；L2 抛错 → 返回 stale 不报错**<br>⑥ 分片路由单测覆盖 userId 边界值，**且 5000 QPS 空跑压测 event loop lag P99 < 50ms** |
| **M2** | 抽卡核心与高并发 | 4 周 | ① `draw.lua` 原子脚本（幂等/扣费/保底/稀有度；限量库存走两段式，默认关闭）<br>② xorshift32 确定性 PRNG + `algorithm_version` 体系<br>③ 保底状态机（软/硬/UP大/十连）+ 跨池继承<br>④ Kafka 异步落库（draw_record/draw_batch/user_card）+ BullMQ outbox 重投<br>⑤ 64 分表 + ES 旁路 + 冷热归档 job<br>⑥ 对账与崩溃补偿 job（余额/库存/保底 + PENDING 扫描）<br>⑦ 重放器（审计）+ 规则模拟接口<br>⑧ autocannon + k6 压测脚本 + 一致性校验脚本 | ① **5000 QPS 持续 15min**：单抽 P99 <150ms、十连 P99 <250ms、错误率 <0.01%<br>② **6 项一致性校验全部 0 误差**（余额/保底/库存/概率/幂等/崩溃补偿）<br>③ 同一 requestId 重放 100 次 → 仅 1 次扣费 1 次发卡<br>④ 抽样 1 万条流水重放一致率 100%<br>⑤ **event loop lag P99 < 50ms 全程不告警**<br>⑥ Redis 主节点故障切换 / 随机 kill 30% Pod → 抽卡不中断、补偿 SLA 达标（P99<20s） |
| **M3** | 三端界面一致 | 3 周 | ① 抽卡演出（页 5）+ 结果页（页 6）+ **弱网回查（页 7）**<br>② 记录 8/9/10、图鉴 11/12、背包 13、转化 14、概率公示 22 完整实现<br>③ **6.5 三端适配清单 21 项全量落地**（含支付能力矩阵 6.5.1）<br>④ PC 响应式（1120px 居中、5×2 十连布局、hover/键盘可达）<br>⑤ 分包与包体优化、CDN 图片、`preloadRule` 预下载<br>⑥ 视觉回归基线（7 主题 × 3 端）+ 三端 E2E 脚本 | ① 三端关键页（6 个）截图 diff **< 0.5%**<br>② 小程序主包 **<1.8MB**、总包 **<5MB**<br>③ 低端安卓机（红米 Note 系列）十连演出 **≥30fps**，无卡顿掉帧<br>④ PC 端 1440/1920 视口无横向滚动条、无元素重叠<br>⑤ 10 连结果页在小程序页面栈限制下可正常返回（redirectTo）<br>⑥ **7 套主题均通过 WCAG AA 门禁（1.6.3）**，`fresh` 4 项历史 FAIL 已修正 |
| **M4** | 测试、压测与上线准备 | 2 周 | ① 全链路压测报告（含 5000 QPS 与 2 倍过载测试）<br>② 混沌演练：Redis 主挂 / MQ 积压 100 万 / DB 慢查询 / 配置服务不可用<br>③ 安全测试：越权、重放、SQL 注入、敏感信息泄露、限流绕过<br>④ 灰度发布演练（10% → 50% → 100% + 回滚）<br>⑤ 监控大屏 + 告警规则（P99/错误率/Redis/DB/积压）<br>⑥ 运维 Runbook（部署、扩容、回滚、对账、应急降级）<br>⑦ 交付文档（架构、接口、数据库、部署） | ① 2 倍过载（10000 QPS）下系统不雪崩，快速失败率 <20% 且可自愈<br>② 混沌演练全部按预案恢复，无数据不一致<br>③ 安全测试 0 高危漏洞<br>④ 灰度回滚 <2 分钟完成且数据一致<br>⑤ Runbook 经第三方（未参与开发的同学）按文档可独立完成一次发布+回滚 |

**团队配置建议（并行推进更快）**

| 角色 | 人数 | 职责 |
|---|---|---|
| 后端 | 2 | draw-service + 配置域 + MQ/分片 + job |
| 前端（uni-app） | 2 | 三端页面 + 动画 + 适配 + 分包 |
| 前端（后台） | 1 | 后台全部页面（M1~M2 为主） |
| 测试 | 1 | E2E、压测、一致性校验、视觉回归 |
| 合计 | **6 人 / 约 14 周** | 含 **M0（2 周）**；单人全栈估算约 22~26 周 |

**关键路径**：`M0 壳子（29 页 + mock）` → `draw.lua 正确性` → `保底状态机` → `一致性校验`。其中 **M0 与后端 M1/M2 可完全并行**（mock 层就是为了解耦），但 M0 是 M3 的前置：壳子没跑通，M3 的"三端一致性"验收无从谈起。`draw.lua` 与保底状态机串行且不可压缩，是 M2 的瓶颈，建议 M1 期间即开始 Lua 原型与压测环境准备。

---

## 9. 风险登记册

| # | 风险 | 等级 | 影响 | 缓解措施 |
|---|---|---|---|---|
| R1 | **微信小程序 iOS 端禁止虚拟支付** | 🔴 高 | iOS 小程序内无法直接付费抽卡，直接影响收入模型与功能范围 | ① 尽早确认（第 10 章 D4）② 预案：iOS 小程序仅提供免费/券抽 + 付费引导至 H5/App（需评估平台规则是否允许"引导"）③ 页面按平台分流（`PayAdapter` 已预留） |
| R2 | **App 上架审核**（抽卡/开箱类可能被要求资质、分级、概率披露） | 🔴 高 | 上架延期或被拒 | ① iOS 走 IAP + App 内概率公示直达 ② 提前准备隐私政策、用户协议、未成年人保护方案 ③ 预留 2~4 周审核缓冲 |
| R3 | **游戏版号 / 公开发行合规** | 🔴 高 | 若面向国内公众发行游戏，需版号，周期以月计 | ① 确认发行范围（企业内部运营 vs 公开发行）② 若无版号，按"非游戏化"包装（工具类/会员权益）需法务评估 |
| **R4** | **Node 事件循环阻塞导致尾延迟劣化** | 🔴 高 | 单 Pod 全部在途请求同时劣化，P99 可从 150ms 跳到秒级；本地测试完全无法复现 | ① **热路径纯 Redis 化**：抽卡同步链路内只做 Lua 调用 + 纯函数选卡，任何可能 CPU 重的逻辑（对账、重放、统计、大 JSON 处理）一律移出（走 job / consumer）② **event loop lag 监控**：`perf_hooks.monitorEventLoopDelay` → Prometheus，P99>50ms 告警、>200ms 定级事故（2.11 硬门禁）③ **autocannon 压测门禁**：每次 MR 跑 60s 基准，P99 与 lag 双双超阈值即阻断合并 ④ ESLint 强制 `no-await-in-loop`、禁同步 crypto / 禁大对象深拷贝 ⑤ 配置预编译为扁平数组，热路径零 `JSON.parse` |
| **R5** | **自建两级缓存与 single-flight 逻辑易出错** | 🟡 中 | 击穿打穿 DB、失效广播丢失导致"同刻不同规则"、`finally` 漏写导致 key 永久卡死 | ① 统一封装 `libs/cache` 的 `TwoLevelCache`，**业务代码禁止直接 new lru-cache 或直连 Redis 做缓存**（ESLint `no-restricted-imports` 强制）② 集成测试必须覆盖两个场景：**1000 并发同 key → 回源次数 = 1**；**L2 抛错 → 返回 stale 值且不抛错**（M1 验收门禁）③ Pub/Sub 至多一次投递 → L1 TTL 保留 30s 作兜底上限，不设永久 ④ `finally` 清理 inflight 写进 code review checklist |
| **R6** | **Node 分片生态弱于 Java**（无 ShardingSphere 级方案） | 🟡 中 | 分片逻辑全靠自建，路由错误会导致"写错库/查不到数据"且难以发现 | ① 2.8.1 定案**应用层薄路由**，代码量约 300 行、纯函数、无黑盒 SQL 改写 ② **路由纯函数单测覆盖边界值**（userId 为负/超 2^53/UUID 字符串 hash）③ 仓储层只暴露 `byUser(userId, ...)`，不提供跨片 API（让错误用法写不出来）④ 表名白名单枚举，防注入 ⑤ **M1 期即用 5000 QPS 空跑压测验证**，不等 M2 才发现 |
| R7 | **uni-app 复杂动画在小程序端性能不足** | 🟡 中 | 十连演出的核心体验打折 | ① 动画只用 `transform/opacity` ② 并发动画上限 3 ③ 小程序侧提供"低特效模式"（配置开关 + 低端机自动降级）④ M1 即做技术验证 demo |
| R8 | **分包体积超限（2MB）** | 🟡 中 | 小程序无法发布 | ① 卡面全走 CDN ② 分包预算表（6.4）+ CI 包体检查门禁 ③ 首版只做必要页面，运营素材后置 |
| R9 | **Redis 热 key / 大 key** | 🟡 中 | 节点 CPU 打满，抽卡超时 | ① 限量库存分段（2.4）② 幂等键 TTL 30min + 结果缓存限 600s ③ 监控 `hotkey` 告警 ④ 客户端 hash tag 保证分散 ⑤ **BullMQ 用独立 db，避免任务队列大 key 拖累抽卡** |
| R10 | **分库分表后运营查询需求膨胀** | 🟡 中 | 后台查询慢或拖垮主库 | ① 所有多维查询强制走 ES（架构上不提供 MySQL 跨片查询入口）② ES 索引按月滚动 ③ 后台查询强制加时间范围（默认近 7 天） |
| R11 | **团队 uni-app 与 NestJS 高并发经验不足** | 🟡 中 | M1/M3 延期；Node 的性能纪律容易失守 | ① M1 第一周做技术探针（条件编译、分包、动画、三端构建、**NestJS + ioredis + 压测基线**）② 提前确定"条件编译只允许在 platform 层"与"热路径 12 条硬约束"规范并 lint 强制 ③ 必要时引入 1 名有 uni-app / Node 高并发经验的顾问 |
| R12 | **客户已有账号/支付体系需对接** | 🟡 中 | 认证与支付模块返工 | ① 确认（第 10 章 D5）② `LoginAdapter`/`PayAdapter` 已按适配器模式设计，替换实现即可，不动业务 |
| R13 | **对账/补偿逻辑不完善导致资损** | 🟡 中 | 用户投诉、财务对不平 | ① 三道对账（分钟级余额、小时级扣费、5 分钟库存）+ PENDING 崩溃补偿 ② 全链路 `requestId` 贯穿 ③ 上线前用 100 万抽压测数据做对账演练 ④ 混沌测试随机 kill Pod 验证补偿 SLA（2.11 第 6 项） |
| R14 | **概率公示与实际不一致** | 🔴 高（v1.3 上调） | **虚假披露**（比概率偏低更严重）：合规处罚、用户信任崩塌 | ① 公示数据服务端下发、前端零计算 ② **仿真硬门禁：偏差 ≤0.05 个百分点，超差阻断发布（错误码 40005），不允许人工旁路**（4.5.1）③ 仿真必须复用线上同一份 Lua 逻辑，报告随 `pool_version` 永久留存 ④ 重放器可自证 |
| R15 | **Kafka 积压导致图鉴/历史长时间延迟** | 🟢 低 | 用户看不到刚抽到的卡 | ① 前端乐观插入 ② 消费组 `lag` 告警 + 自动扩容消费者（≤分区数）③ 极端情况降级"按需实时重算" ④ 分区数预留（16）避免后续扩分区打乱 key 顺序 |
| **R16** | **十连保底被实现成"事后改写序列"**（照抄原型 `gacha.js:81-90`） | 🟡 中（v1.3 新增） | ① 同 seed 重放结果不一致 → 审计失效 ② 补偿前滚与首发结果不符 ③ `since4` 口径错误导致实际概率偏离公示 | ① 2.5.1 三条工程红线写进 PR checklist ② Code Review 明确驳回 `if 不满足 then 结果[i].rarity = x` 形态 ③ 回放测试逐抽比对 `raritySeq`，必须覆盖"前 9 抽全 3 星"构造用例 ④ 十连保底只在 `i==times` 判定阶段生效，与 4.1 顺序一致 |
| **R17** | **浅色主题（`fresh`）对比度不达标** | 🟢 低（v1.4 已闭环） | 户外光下文字/按钮看不清：概率数值、余额、风险提示可读性受损，**合规披露可能被视为无效** | ① 1.6.3 WCAG AA 门禁（**21 组组合**，构建期 + CI 双执行）② **`fresh` 已于 v1.4 完成 14 个变量的色值修订，复测 21/21 全过（4 项 FAIL 归零）** ③ 新主题未过门禁不允许合并 ④ 稀有度语义色在任何主题下都必须与背景达 AA ⑤ 注意：`--rarity-5` 与 `--warning` 同源时必须**拆成两个值**（星底与页面底明度差太大） |
| **R18** | **理性消费计数/每日限额被前端绕过** | 🟡 中（v1.3 新增） | 合规动作"形同虚设"，抽查时无留证 | ① 计数落 `user_daily_counter` / `user_session_counter`，**服务端计算日期与阈值** ② `session_key` 未登录也用 `day:` 前缀，杀进程无法重置 ③ 判定用"跨越阈值"而非"等于阈值"，一次十连跳档不漏 ④ Redis 实时计数与 MySQL 留证每小时对账 ⑤ 阈值与文案配置化（`compliance_rule`），改口径不发版 |
| **R19** | **卡面 / 素材版权（D12）**：原型内测用了第三方 IP（圣斗士）素材，若未替换即公开发行 | 🔴 高（v1.4 新增） | 侵权索赔、应用商店下架、版号审批受阻，**属"上线即致命"类风险** | ① 首版卡面**全部走占位几何渲染**（1.6.1），美术后置 ② 公开发行构建校验 `build-config/ip-denylist.json`，命中即**构建失败**（把口头承诺变成 CI 断言）③ 每个 `card.image` 必须登记来源与授权单号（`card_asset_source` 字段 + 后台必填）④ 发行前由法务对素材清单签字；⑤ 运营侧文案/公告内不得出现第三方作品名 |

---

## 10. 决策记录（已确认）

> **状态说明**：本节原为"待用户确认事项"，现全部**已确认**（确认日期 **2026-11-13**）。表格保留"当初的候选与理由"，便于后续交接与复盘时理解"为什么这么定"。
> D1 为用户明确指定；D2~D10 用户确认"按架构师默认值执行"。

| # | 决策点 | 结论（✅ 已确认 2026-11-13） | 决策依据 / 当初的候选 |
|---|---|---|---|
| **D1** | **服务端语言/框架** | ✅ **已确认：Node.js 24 LTS + NestJS 11 + TypeScript 5.x（HTTP 适配器用 Fastify）** | 用户指定 Node.js。选型细化与四方案对比（NestJS / C# 生态 / Java 生态 / Go）见 **7.1**；核心理由：与前端同语言 → zod 契约**运行时物理同源**（三端一致性第五道防线）、团队 TS 能力栈不浪费、招人面最宽。已如实列明 Node 的四个短板（单 Pod 吞吐、无开箱二级缓存、事件循环阻塞、分片生态）及各自应对。 |
| **D2** | **目标量级：DAU 与峰值 QPS** | ✅ **已确认：DAU 100 万、抽卡峰值 5000 QPS（≈3 万抽/s）** | 保留架构师默认口径。容量推算见 2.10（Redis 3主3从 / MySQL 8库64表 / draw-service 12~14 Pod / Kafka 3 Broker）。若后续实际量级下降至 10 万 DAU，可降为 1主1从 Redis + 16 分表，成本降约 60%。 |
| **D3** | **发行范围与合规深度**（是否国内公开发行、是否需版号、是否上架商店、是否多语言） | ✅ **已确认：面向中国大陆公开发行，按最严合规口径实现**（概率公示 + 实名认证 + 未成年人消费限额 + 抽卡记录留存）；**首版仅简体中文** | 版号申请由商务侧并行推进，不阻塞开发（技术侧必须先具备合规能力）。实现要点见 4.5。多语言暂不做，`shared` 预留 i18n 目录。 |
| **D4** | **支付通道与首版收费范围** | ✅ **已确认：① iOS 小程序仅免费抽/券抽，不提供任何付费入口、不做外部支付引导 ② App 上架走 IAP ③ 首版不做真实货币充值，仅虚拟币 + 抽卡券（后台发放/活动产出）** | 微信平台规则禁止 iOS 小程序内虚拟支付（R1）；首版不做充值可规避支付资质、退款、财务对账的完整链路，工作量减少约 4 周。充值放二期，`PayAdapter` 已预留。 |
| **D5** | **账号体系** | ✅ **已确认（按默认）：新建账号体系**（手机号验证码 + 微信登录 + 设备游客态合并），预留 SSO/第三方对接接口 | 分片键依赖 `userId` 稳定性，自建可控性最好。 |
| **D6** | **抽卡经济模型数值** | ✅ **已确认（按默认）：单抽 160 钻 / 十连 1600 钻（无折扣）；重复卡转化 N/R/SR/SSR = 5/20/100/500 钻** | 不影响架构（配置化）。正式数值由产品侧在 PRD 阶段最终锁定，改动无需改代码。 |
| **D7** | **保底具体参数** | ✅ **已确认（按默认）：SSR 基础 0.6%；软保底第 74 抽起每抽 +6%；硬保底 90 抽；UP 大保底歪 1 次必中；十连必出 SR+；公开保底进度条** | 全部落 `guarantee_rule` JSON 配置（3.2），可后台调整。若运营后续要求隐藏进度条，配置开关即可。 |
| **D8** | **限量卡（全服限量）** | ✅ **已确认（按默认）：架构支持但首版关闭**（`is_limited=0`） | 限量卡需两段式库存扣减（2.4，因 Redis Cluster slot 约束），首版不启用可简化 M2；开启时无需改架构。 |
| **D9** | **部署形态** | ✅ **已确认（按默认）：Docker Compose 起步（M1~M2）+ K8s 生产（M4），两套都交付** | 先跑通再上编排，避免早期过度工程；客户若无 K8s 能力则用 Compose + 双机主备。 |
| **D10** | **看板指标口径与后台范围** | ✅ **已确认（按默认）：首版看板 6 项指标（DAU、抽卡量、各稀有度出货率、保底触发率、限量库存余量、实时 QPS/P99）；导出与多级审批放二期** | 控制 M1/M2 后台工作量；ES/ClickHouse 仍是必须（运营流水检索与 BI 分离，见 2.8）。 |

### 10.1 补充决策（v1.4：D11 已裁定；新增 D12 / D13）

| # | 决策点 | 结论 | 落地位置 / 依据 |
|---|---|---|---|
| **D11** | **Q3：新手池"前 10 次十连必出 SR 及以上"承诺是否成立** | ✅ **已确认（2026-11-13，选 A：删文案、不补实现）**。新手池文案改为 **「每 10 抽必出 4 星及以上」**，与**已实现**的 `ten_pull_rule_json{minRarity:4,count:1}` 完全一致；**代码侧不实现任何额外保底规则**，不新增 `beginner_sr_guarantee` 计数器，不新增 Lua 分支 | 配置侧改 `card_pool.tagline`（无需发版）；公示页文案随 `guarantee_rule` 渲染（4.5）。**理由**：原文案相当于"前 100 抽内必出 ≥1 张 SR"，而通用十连保底本来就每 10 抽给一张 SR，二者叠加只是"承诺了必然成立的事"，却让公示口径无法自洽（多一层无法解释的保底）。选 B 需 3~5 人日换一个本已成立的承诺，不划算 |
| **D12** | **卡面资源策略：交付期用占位卡面，美术后置；不绑任何 IP** | ✅ **已确认（2026-11-13）**。① 首版全部卡面走**程序化占位渲染**（`style` + `color` 生成几何构图），美术资源到位后**只换数据、不改页面**；② **不绑定任何 IP**：圣斗士素材仅限内测演示，**公开发行前必须全部替换**（法务与商务侧并行推进授权或原创） | 实现见 **1.6.1「卡面资源策略」**（`CardArt` / `CardPlaceholder` 两层结构）；模块归属见 6.3；版权风险见第 9 章 **R19** |
| **D13** | **首期范围 = 全量前端壳子（29 页 × 四端 + mock 数据层），后端后接** | ✅ **已确认（2026-11-13）**。M0 里程碑目标：三端能跑通 29 页全部跳转与交互、7 套主题可切换、**数据全部来自 mock**、不接后端、不含真动画精修 | 里程碑见 **第 8 章 M0**；mock 层位置与硬约束见 **1.3 / 6.3**；任务分解见 `docs/02-frontend-shell-tasks.md` |

> **D11 的一个提醒（交付前请产品确认一次）**：如果运营坚持在文案里保留"**前 10 次**十连"这个时间限定语，它会被读成另一种承诺（"新手池前 10 次十连之内必出 4★+"）。而新手池 `total_limit=50`（只有 5 次十连），该限定语既无意义又制造歧义。**建议就用「每 10 抽必出 4 星及以上」**，不要在文案里加次数前缀。

---

## 附录 A. 术语表

| 术语 | 说明 |
|---|---|
| 卡池（Pool） | 一组可抽取卡牌的集合，带时间窗、消耗、概率规则 |
| 保底（Pity） | 保证用户在一定抽数内必得目标稀有度的机制 |
| 软保底 | 达到某抽数后目标稀有度概率逐抽递增 |
| 硬保底 | 达到某抽数时目标稀有度概率强制 100% |
| UP | 当期"概率提升"的指定卡牌 |
| 大保底 | 出目标稀有度但非 UP 后，下次目标稀有度必为 UP |
| 保底分组（pity_group） | 共享保底计数的卡池集合标识 |
| algorithm_version | 抽卡算法+规则结构版本，用于历史可复现 |
| config_hash | 配置快照的 SHA-256，流水中引用以实现"用当时的规则解释当时的流水" |
| hash tag | Redis Cluster 中 `{...}` 语法，强制同 tag 的 key 落同一 slot |
| 分段库存 | 把单一库存计数器拆为 N 个 key 以分散热点 |
| **星尘（dust）** | v1.3 第三币种，**只能用于兑换商店**，主要由重复卡转化产出，不能抽卡、不能兑回钻石 |
| **总次数上限（total_limit）** | 卡池维度"每用户累计可抽次数"，用尽后该用户对该池进入 `CLOSED` 终态（新手池 = 50） |
| **每日免费单抽（has_free）** | 每自然日（`Asia/Shanghai`）1 次免费单抽，扣减优先级最高（免费 > 券 > 钻石） |
| **UP 大保底** | 出目标稀有度但非 UP 后，下次必为 UP；**仅对 5 星生效**，4 星 UP（50%）无大保底 |
| **十连保底约束** | "一批 10 抽至少 1 张 SR+"必须在第 10 抽的稀有度判定阶段作为约束生效，禁止抽完再改写序列（见 2.5.1） |
| **弱网回查（request 状态查询）** | 用 `requestId` 查询幂等键状态（DONE/PENDING/FAILED）的只读接口，不产生新抽卡（见 5.2.2 U08） |
| **理性消费拦截** | 累计抽数达阈值时弹提示（默认 50/100），三出口（查看统计/先休息/继续），计数服务端化（见 4.7） |
| **支付能力矩阵** | `getPayCapabilities()` 返回 `{free,ticket,diamond}`，UI 按能力渲染、服务端二次拦截；iOS 小程序 `diamond=false`（见 6.5.1） |
| **主题令牌（theme tokens）** | 1 份 `tokens.base.json` + 7 套 `themes/*.json`（各约 50 个颜色变量），构建产出 `tokens.css` 的 7 组 `[data-theme]` 规则（见 1.6.1） |

## 附录 B. 关联文档（后续产出）

| 文档 | 负责 | 状态 |
|---|---|---|
| `docs/02-prd.md` 产品需求文档 | 产品经理 | 待启动（本方案评审通过后） |
| `packages/shared/src/schema/*.ts` zod 契约（唯一真源） | 架构 + 后端 | 待启动（M1） |
| `openapi/*.yaml` OpenAPI 文档（由 zod 生成，不手写） | 后端（构建期产出） | 待启动（M1） |
| `docs/04-db-schema.sql` 建表脚本（64 分表 + 路由映射） | 后端 | 待启动 |
| `docs/02-frontend-shell-tasks.md` 前端壳子任务分解（M0，29 页 × 四端 + mock） | 架构 | ✅ 已产出（v1.4） |
| `docs/sequence-diagram.mermaid` | 架构 | ✅ 已产出（v1.3 已同步：含十连约束、弱网回查、消费拦截） |
| `docs/class-diagram.mermaid` | 架构 | ✅ 已产出（v1.3 已同步：新增资源/任务/商店/公告/计数器域） |
| `docs/05-test-plan.md` 测试与压测方案（含 autocannon/混沌场景） | 测试 | 待启动 |

## 附录 C. 版本记录

| 版本 | 日期 | 变更 | 作者 |
|---|---|---|---|
| v1.0 | 2026-11-13 | 首版架构方案：多端组织 / 高并发 / 数据模型 / 保底状态机 / 接口契约 / 页面模块 / 选型 / 路线（服务端原定 Java 生态） | 架构师 |
| v1.1 | 2026-11-13 | 服务端改为 C# 生态（后被 v1.2 取代，本节保留以记录决策变更轨迹） | 架构师 |
| **v1.2** | **2026-11-13** | **服务端定档 Node.js 24 LTS + NestJS 11 + TS 5.x（用户指定）**。整篇统一：第 2 章实现口径全量换 Node 生态（ioredis/defineCommand、mysql2 薄路由、kafkajs、lru-cache + 自建 single-flight、事件循环硬约束、BullMQ 定时任务）、2.3 新增崩溃窗口 SLA（PENDING 15s/补偿 10s/P99<20s）、2.4 新增两段式库存扣减（Cluster slot 约束）、2.8.1 新增分片三方案取舍与冷热路径分离、2.10 容量改 12~14 Pod 与 Kafka 规格、2.11 新增 event loop lag 与崩溃补偿校验、第 5.6 改 zod 单一真源、第 7 章全部重写（四方案对比 + 完整选型表）、第 9 章风险重编号并新增 R4/R5/R6、第 10 章全部标记已确认、新增附录 D 实现映射表 | 架构师 |
| **v1.3** | **2026-11-13** | **按用户交付的三端原型（`prototype/`，3131 行）增量对齐**。新增「原型对齐说明」（原型为 UI/交互事实来源，Q1/Q2/Q3 三处例外显式标注）。**1.6** 设计令牌由单套改为 `tokens.base.json` + 7 套 `themes/*.json`，新增小程序主题落地代码级方案（根 view `:class`，禁 `:root`）与 **WCAG AA 对比度验收门禁**（12 组组合，`fresh` 4 项 FAIL 列为修复项）。**2.5.1** 新增 Q1：十连必出 ≥4 星必须是第 10 抽判定阶段的约束，禁止事后改写序列（3 条工程红线）。**3.2** `card` 增 `title/series/attr/color/style/tagline`，`card_pool` 增 `total_limit/has_free/rule_version`，卡池展示态改由排期派生。**3.4（新增，原 3.4~3.6 顺延）** 新增资源/任务/内容域 10 张表：`card_convert_log`、`task_def`、`task_progress`、`task_claim`、`shop_item`、`shop_order`、`user_item`、`announcement`、`user_daily_counter`、`user_session_counter`；`user_currency` 由双币种扩为三币种（钻石/抽卡券/星尘）并明确扣减优先级；新增 `user_settings`、`compliance_rule`。**第 4 章** 新增 3 条保底规则（新手池 `total_limit=50`、每日免费单抽、4 星 UP 无大保底）+ 状态机新增 `CLOSED` 终态；**4.5.1** 新增 Q2（公示概率仿真硬门禁，偏差 ≤0.05 个百分点阻断发布，含对 SR 13% 的质疑）；**4.6（新增）** 抽卡前置校验与支付方式选择；**4.7（新增）** 理性消费与合规拦截。**第 5 章** 接口由 14 条扩为 32+3 条、按 7 域重组，新增 `GET /draw/requests/{requestId}`（弱网回查，对齐 2.3 前滚日志）与资源域 8 条、合规/运营 6 条，新增错误码 30009~30015、40005。**6.1** 页面清单由 11 页扩为 **29 页**（17 P0 / 12 P1），补路由域、分包、页面状态、接口引用、三端差异。**6.4** 分包与包体重算（主包 15 页 ≤1.8MB，合计约 4MB）。**6.5** 适配清单 20→21 项，新增**支付能力矩阵**（`getPayCapabilities()`，iOS 小程序 `diamond:false`）。**第 10 章** 新增 D11（Q3，待裁定）。附录 A 补术语。 | 架构师 |
| **v1.4** | **2026-11-13** | **三项裁定落地 + fresh 主题无障碍修订 + M0 壳子范围**。① **D11 已裁定（选 A）**：新手池文案改「每 10 抽必出 4 星及以上」（= 已实现的 `ten_pull_rule_json`），不补额外保底，第 10 章 10.1 由"待裁定"改为"补充决策"，待裁定数归零；② **新增 D12**（占位卡面 + 不绑 IP）：1.6.1 补「卡面资源策略」——`CardArt` / `CardPlaceholder` 两层结构 + ESLint `no-direct-card-art` + `ip-denylist.json` 发布门禁；6.3 补两个组件的职责；第 9 章新增 **R19 版权风险**；③ **新增 D13**（首期做全量前端壳子）：1.3 目录补 `packages/api-mock`、6.3 补 mock 硬约束（返回类型 = zod `z.infer`、抽卡 mock 复用真实保底逻辑、`VITE_USE_MOCK` 一键切换、页面零改动）、第 8 章新增 **M0 里程碑**（2 周，7 条硬验收）；④ **`fresh` 主题对比度修订**：14 个变量改色（`--accent` #1a9a96→#0f7d79、`--grad-btn` →#14827d/#0b6a66、`--warning` →#8f6a12、`--rarity-3/4/5` →#1f5f9e/#6a2fb0/#7d5a0c 等），1.6.3 补修订前后对照与 **21 组复测（FAIL 0）**，门禁由 12 组扩为 21 组，R17 降级为已闭环；⑤ 新增 `docs/02-frontend-shell-tasks.md`；⑥ 0.4 决策数改为 13 项已确认 / 0 项待裁定 | 架构师 |

> **文档冻结说明**：本文档已冻结在 **v1.4**（上表最后一版，即本文件最终版本），不再随代码演进更新。文中架构、容量、接口与里程碑描述均为 2026-11-13 的**设计目标**；当前实现范围请以根 `README.md` 的「已实现 / 未实现 / 明确不做」表与 `docs/04-portfolio-roadmap.md` 为准。

---

## 附录 D. 服务端实现映射表（Java → Node.js）

> 用途：团队若有人来自 Java 背景，按下表一一对应即可，**每行都是本项目实际会用的包**（版本为约束下限，锁在 `pnpm-lock.yaml`）。
>
> **⚠️ 阅读说明（也是自查口径说明）**：本表第二列"原 Java 生态常见做法"为了便于对照迁移，**刻意保留了少量历史技术名词**（Java 系框架、定时任务库、MQ 产品名等具体名称）。这些字样**仅出现在本附录的这一列**，属"迁移映射对照"性质；**全文任何技术选型、架构描述、部署方案中都不再出现这些技术**。另一套已作废的服务端技术栈（C# 生态）也只在 7.1 的四方案对比与版本记录中以"C# 生态"名义被提及，不再作为任何实现依据。

| 能力 | 原 Java 生态常见做法 | **本项目 Node.js 实现** | 关键 API / 配置要点 | 易踩的坑 |
|---|---|---|---|---|
| **Redis 客户端** | Jedis / Lettuce | **`ioredis@^5.4`** | `new Redis.Cluster([...], { scaleReads: 'slave' })`；DI 内单例注入 | **① 必须单例**，禁止每请求 `new Redis()`（打爆 `maxclients`）；② Cluster 下 `SCRIPT LOAD`/`EVALSHA` 由 `defineCommand` 自动处理 |
| **Lua 脚本** | `DefaultRedisScript` + `RedisTemplate.execute` | **`ioredis` 的 `defineCommand`** | `redis.defineCommand('draw', { numberOfKeys: N, lua: drawLua })` → 调用 `redis.draw(N, ...keys, ...args)`；首次自动 `EVAL` 后续 `EVALSHA` | **① key 必须全部显式传入且同 hash tag**，否则 `CROSSSLOT` 报错；② **禁止脚本内 `..` 拼 key**；③ 参数只能是 string/number（传对象会被 `String()` 成 `[object Object]`）；④ 全局限量库存在不同 slot → 必须拆第二段脚本（2.4） |
| **ORM / 分库分表** | MyBatis + ShardingSphere 客户端分片 | **热路径：自建 `libs/shard-router`（~300 行）+ `mysql2@^3.11` 手写 SQL + 表名后缀**<br>**冷路径：`kysely@^0.27`（或 Prisma）只连不分片表** | 路由：`route(userId) → { db: 0..7, table: 'draw_record_' + (hash & 63) }`；驱动用 `pool.execute(sql, params)`（服务端预编译） | **① 禁止一套 ORM 打通冷热路径**（2.8.1 已论证）；② 表名必须白名单枚举，禁止字符串拼接用户输入；③ `mysql2` 的 `DECIMAL` 默认返回对象，需 `decimalNumbers: true`；④ 连接池 `connectionLimit` + `queueLimit` 必须设（2.9） |
| **消息队列（流水落库）** | RocketMQ / Kafka | **`kafkajs@^2.2`** | `producer({ idempotent: true, maxInFlightRequests: 1 })`；`acks: -1`；消费端 `eachBatchAutoResolve: false` 手动提交 | **① 消费端必须手动提交 offset**，否则批量失败会丢消息或重复；② `maxInFlightRequests > 1` 会破坏幂等生产者顺序保证；③ `producer.send()` 在热路径**不 await 阻塞响应**，失败进 outbox |
| **消息队列（延时/重试任务）** | Quartz + 自建重试表 / RocketMQ 延时消息 | **`bullmq@^5`**（基于 Redis） | `new Queue('draw-recover', { connection: redisDb1 })`；`queue.add(..., { repeat: { every: 10000 } })` | **① 与业务 Redis 分 `db`**（`db:1`），避免队列大 key 影响抽卡；② `removeOnComplete/removeOnFail` 必须设上限，否则 Redis 无限膨胀；③ repeatable job 天然跨 Pod 去重（比 cron 安全） |
| **L1 进程内缓存** | Caffeine | **`lru-cache@^11`** | `new LRUCache({ max: 500, ttl: 30000, ttlAutopurge: true, allowStale: true })` | **① `max` 不设 = 内存无界 → OOM**；② `ttlAutopurge` 不开则不会主动清理；③ 只给 LRU，**击穿/失效/降级必须自己写**（见下行） |
| **L2 + 二级缓存编排** | Java 声明式缓存注解 + Redis + 自建击穿保护 | **自建 `libs/cache` 的 `TwoLevelCache`**（L1 `lru-cache` + L2 ioredis） | `Map<key, Promise>` 做 single-flight；`try/finally` 清 inflight；订阅 `cfg:invalidate` 清 L1；L2 失败回落 stale | **① `finally` 漏写 → 该 key 永久卡死**（一次异常就再也不会回源）；② Pub/Sub 至多一次投递 → L1 TTL 必须保留作兜底；③ 必须有集成测试：1000 并发同 key → 回源 1 次（2.7） |
| **参数校验** | Bean Validation（`@Valid` + `@NotNull`） | **`zod@^3.23` + `nestjs-zod`** | `const DrawReq = z.object({...})`；`@UsePipes(new ZodValidationPipe(DrawReq))`；类型 `z.infer<typeof DrawReq>` | **① schema 必须放 `packages/shared`**，否则前端复用到的是另一份 → 契约漂移；② zod 的 `.parse()` 抛 `ZodError`，需全局异常过滤器转成统一错误码 |
| **鉴权 / 授权** | Java 注解式安全框架 + JWT + 方法级授权注解 | **`@nestjs/jwt@^11` + `@nestjs/passport`（`passport-jwt@^4`）+ `@casl/ability@^6`** | `JwtAuthGuard`（全局）+ `@Public()` 装饰器放行；CASL `AbilityFactory` 按 role 构造，`@CaslGuard('pool:publish')` | **① access/refresh 双 token**，refresh 存 Redis 可吊销；② 登出需 `jti` 黑名单（Redis，TTL=剩余有效期）；③ CASL 规则必须单点定义 + 单测，避免散落 |
| **定时任务** | `@Scheduled` / Quartz | **`@nestjs/schedule@^4`（固定周期）+ BullMQ repeatable（需去重的任务）** | `@Cron('0 * * * * *')`；需"只跑一份"的（补偿扫描、对账、归档）用 BullMQ | **① `@Cron` 在多副本下会每副本各跑一次** → 凡是"不能重复执行"的一律 BullMQ；② 长任务要设超时与心跳，否则 BullMQ 会重复投递 |
| **指标** | Micrometer + Actuator | **`prom-client@^15`** + `@willsoto/nestjs-prometheus` | `new client.Histogram({ name: 'draw_duration_seconds', buckets: [...] })`；`/metrics` 端点 | **① 必须自建三个关键 histogram**：HTTP 耗时、Redis 脚本耗时、**event loop lag**；② 默认 Node 指标里没有 lag，不埋就看不见阻塞 |
| **event loop lag** | （无对应物） | **`perf_hooks.monitorEventLoopDelay`** | `const h = monitorEventLoopDelay({ resolution: 20 }); h.enable();` 每次抓取 `h.percentile(99)` 并 `h.reset()` | **① 忘记 `reset()` → 数值只增不减，误判**；② `resolution` 太小会增加开销（20ms 合适）；③ 这是 Node 唯一能提前发现阻塞的信号（2.2） |
| **日志** | Logback + MDC（traceId） | **`pino@^9` + `pino-http`** | `pino({ redact: ['req.headers.authorization'] })`；pino-http 自动注入 `reqId`；OTel 注入 `traceId` | **① 热路径禁 `console.log`**（同步写 stdout 阻塞事件循环）；② 生产用 `transport` 异步落盘或 stdout；③ 脱敏必须配 `redact`（手机号/token） |
| **链路追踪** | SkyWalking / Micrometer Tracing | **`@opentelemetry/sdk-node` + `auto-instrumentations-node`** | 启动最早期 `NodeSDK.start()`；自动埋 `http`/`ioredis`(需 `instrumentation-ioredis`)/`mysql2`/`kafkajs` | **① 必须在 `main.ts` 最顶部先加载**（在 Nest 之前），否则自动埋点挂不上；② 采样率 1% + 慢请求/异常全采，否则峰值下 OTel 本身成为瓶颈 |
| **配置 / 热更新** | Nacos + `@RefreshScope` | **卡池配置走 `pool_version` 表 + 两级缓存（2.7）；通用开关用 `@nestjs/config` + Nacos HTTP 拉取（可选）** | `ConfigService.get()`；业务配置变更靠 `cfg:invalidate` 广播 | **① 不要用配置中心管卡池配置**——它是业务数据，需要版本快照与审计（3.2）；② 环境变量与 Nacos 优先级要明确，否则线上被本地 `.env` 覆盖 |
| **单元 / 集成测试** | JUnit + Mockito + Testcontainers | **`vitest@^2`（单测）+ `supertest@^7`（HTTP）+ `testcontainers@^10` + `@testcontainers/redis`（真实依赖）** | `globalSetup` 起 1 个 Redis + 1 个 MySQL 容器供全套复用；Lua 用真实容器跑 | **① Lua 的正确性无法用 mock 验证**（cross-slot、ARGV 编码、cjson 行为都只有真 Redis 能暴露）；② 容器复用必须 `globalSetup`，否则每文件起容器跑不完；③ Redis 容器需 `--save ''` 提速 |
| **对象映射** | MapStruct | **手写映射函数（推荐）或 `@nestjs/mapped-types`（仅 DTO 派生）** | 热路径手写 `toDrawItem(row)`；冷路径可容忍少量重复 | **① 禁止运行时反射式映射库（`class-transformer` 的 `plainToInstance`）进热路径**，每次调用都是递归反射，成本高且不可预测；② 映射函数放 `libs/mapping`，与 DTO 一起演进 |
| **JSON 序列化** | Jackson（对象池/代码生成） | **`fast-json-stringify@^6`（按 schema 预编译）或手写拼装；默认 `JSON.stringify` 仅用于冷路径** | `const stringify = fastJson(DrawResultSchema)` 预编译一次，热路径复用 | **① 别在最热路径用通用 `JSON.stringify`**（遍历 + 类型判断）；② 用 fast-json-stringify 时 schema 与实际对象不一致会**静默丢字段**，需契约测试兜住 |
| **熔断 / 限流 / 并发闸门** | Resilience4j / Sentinel | **`opossum@^8`（熔断）+ `p-limit@^6`（并发）+ `bottleneck@^2`（令牌桶）** | 见 2.9 | **① Node 没有"线程池排队"这个天然背压**，无上限排队会吃光内存；② 熔断器要区分"Redis 超时"与"业务错误" |
| **压测** | JMeter / Gatling | **`autocannon@^7`（单接口基准）+ k6（全链路场景）** | `autocannon({ url, connections: 10, amount: 200000 })`；与 `monitorEventLoopDelay` 并行采样 | **① 压测机与目标机必须分离**（同机会互相抢 CPU，数据无意义）；② 压测前必须 `/warmup`（V8 JIT 未优化时前几千请求偏差极大）；③ 必须同窗口看 event loop lag，否则"吞吐达标但延迟抖动"会被漏掉 |
| **容器镜像** | Temurin JDK + jib | **`node:24-alpine` 多阶段构建** | `pnpm deploy --prod` 产出仅生产依赖；`USER node`；`tini`/`--init` 处理信号；`NODE_OPTIONS=--max-old-space-size=768` | **① alpine 的 musl 与部分原生模块（如旧版 bcrypt）不兼容** → 改用 `node:24-slim`；② 忘记 `--init` 会导致 SIGTERM 无法优雅退出（滚动更新丢在途请求）；③ 镜像内必须带 `pnpm-lock.yaml` 对应版本，不可 `npm install` 现解析 |
| **健康检查** | Actuator `/health` | **`@nestjs/terminus`** | `HealthCheckService` + `RedisHealthIndicator` + MySQL/Kafka indicator；区分 `liveness`（仅进程存活）与 `readiness`（依赖可用） | **① liveness 不要检查依赖**，否则 Redis 抖动会把所有 Pod 一起重启（雪崩放大）；② readiness 才检查 Redis/DB |

---

> **本方案的核心主张**（便于评审抓重点）：
> 1. **一致性靠"一套代码 + 共享状态机 + zod 单一真源 + 视觉回归"四道防线保证，而不是靠规范与人力。**（Node 栈让"同一份 schema 在前后端运行时共用"成为物理事实，这是本方案最强的一块地基）
> 2. **高并发靠"把强一致压缩进一个 Redis 原子脚本"，而不是加机器。** 同步链路里没有 MySQL、没有分布式锁、没有分布式事务。
> 3. **可审计靠"seed + algorithm_version + pity_snapshot + config_hash"四要素重放，而不是靠日志。** 概率类系统必须能自证清白。
> 4. **可运营靠"配置全部版本化 + 灰度 + 模拟重放"，而不是靠发版。** 运营改概率不该碰代码。
> 5. **Node 的性能靠"纪律"而非"运气"**：12 条热路径硬约束 + event loop lag 门禁 + autocannon 压测阻断，因为事件循环被阻塞时不会有任何警告，只会集体变慢。

