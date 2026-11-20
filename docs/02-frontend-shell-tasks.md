# 前端壳子任务分解（M0 · 29 页 × 四端 + mock 数据层）

> **本文档是什么**：`docs/01-architecture-tech-plan.md`（v1.4）第 8 章 **M0 里程碑**的执行版任务书。架构文档回答"为什么这么设计"，本文档回答"工程师明天先建哪个文件、组件叫什么、页面按什么顺序做、做完算不算完"。
>
> **不重复架构文档**：页面职责、路由、分包、接口编号、数据模型一律引用 `01` 的章节号，本文档只补"文件级"与"顺序级"信息。
>
> **前置**：`01` 已确认 D1~D13（2026-11-13）。M0 **不接后端**，数据全部来自 `packages/api-mock`。
>
> **标记约定**：`[新建]` = M0 要新建；`[生成]` = 由构建/脚本产出，**不手写**；`[复用]` = 来自 `01` 已定义的结构；`[M0 不做]` = 只留空壳或占位。

---

## 1. Monorepo 完整目录树（文件级）

### 1.1 根与工具链

```
AICar/
├─ pnpm-workspace.yaml                    [新建]  packages/* apps/*
├─ package.json                           [新建]  根脚本：dev:user / dev:admin / dev:server / build:h5 / build:mp-weixin / build:app / lint / test / gen:tokens
├─ tsconfig.base.json                      [新建]  strict + paths（@aichar/*）
├─ .nvmrc                                  [新建]  20
├─ .eslintrc.cjs                           [新建]  含 4 条自定义规则（见 §2.6）
├─ .stylelintrc.cjs                        [新建]  禁 hex/rgb 字面量 + 禁 :root（小程序）
├─ .prettierrc                             [新建]
├─ .editorconfig                           [新建]
├─ .env.example                            [新建]  VITE_USE_MOCK / VITE_API_BASE
├─ .husky/pre-commit                       [新建]  lint-staged
├─ ip-denylist.json → 见 packages/build-config
└─ docs/
    ├─ 01-architecture-tech-plan.md        [已存在]
    ├─ 02-frontend-shell-tasks.md          [新建]  本文档
    ├─ sequence-diagram.mermaid            [已存在]
    └─ class-diagram.mermaid               [已存在]
```

### 1.2 `packages/design-tokens`（7 套主题的唯一真源）

```
packages/design-tokens/
├─ package.json                            [新建]  name: @aichar/design-tokens
├─ tokens.base.json                        [新建]  与主题无关：尺寸/间距/字阶/圆角/动效时长/层级/断点/z-index
├─ themes/
│   ├─ goldcloth.json                      [新建]  ★ 默认主题（约 50 个颜色变量）
│   ├─ star.json                           [新建]
│   ├─ sakura.json                         [新建]
│   ├─ cyber.json                          [新建]
│   ├─ ink.json                            [新建]
│   ├─ fresh.json                          [新建]  ★ 用 01 §1.6.3 的**修订后色值**，不要抄 themes.css
│   └─ ocean.json                          [新建]
├─ schema/theme.schema.json                [新建]  变量名白名单 + 必填 + 颜色格式
├─ scripts/contrast.ts                     [新建]  WCAG 计算（21 组，见 01 §1.6.3）
├─ scripts/build.ts                        [新建]  JSON → CSS/SCSS/uni JSON
└─ dist/
    ├─ tokens.css                          [生成]  :root 兜底 + 7 组 [data-theme="x"]
    ├─ tokens.scss                         [生成]
    ├─ uni-theme.json                      [生成]  运行时注入用
    ├─ card-styles.css                     [生成]  7 种 card.style 模板（silver/bronze/gold/sea/god/goddess/hades）
    └─ contrast-report.md                  [生成]  每主题 21 组实测值
```

### 1.3 `packages/shared`（三端一致性内核）

```
packages/shared/
├─ package.json                            [新建]
├─ src/types/
│   ├─ index.ts                            [新建]  re-export
│   ├─ enums.ts                            [新建]  Rarity{3,4,5} / PoolStatus / TaskGroup / StockType / AnnouncementType / PayType / CurrencyType
│   └─ dto.ts                              [新建]  **全部由 zod z.infer 导出，不手写 interface**
├─ src/schema/
│   ├─ index.ts                            [新建]
│   ├─ common.ts                           [新建]  ApiResponse<T> / CursorPage<T> / ErrorCode
│   ├─ pool.ts                             [新建]  U01~U05 的出参
│   ├─ draw.ts                             [新建]  U06~U08（含 RequestStatus: DONE|PENDING|FAILED）
│   ├─ record.ts                           [新建]  U09~U11
│   ├─ card.ts                             [新建]  U12~U15
│   ├─ resource.ts                         [新建]  U16~U23（wallet/ledger/coupons/items/tasks/claim/shop/redeem）
│   ├─ content.ts                          [新建]  U24~U26（announcements/faq）
│   ├─ compliance.ts                       [新建]  U27/U28
│   ├─ user.ts                             [新建]  U29~U32（share/profile/settings/pity）
│   └─ auth.ts                             [新建]  A01~A03
├─ src/domain/                             ★ 纯函数，前后端与 mock 共用
│   ├─ rarity.ts                           [新建]  rarityRank / compare / 显示名
│   ├─ pity.ts                             [新建]  ★ advancePity() / computeLeftToHard() / isSoftActive() / upReady()
│   ├─ drawRule.ts                         [新建]  ★ rollRarity() / applyTenPullConstraint() / pickUp4()（**mock 的抽卡必须调这里**）
│   ├─ convert.ts                          [新建]  convertOf(rarity, isNew) → {diamond, dust}（5→88/20、4→16/5、3→4/1）
│   ├─ payPriority.ts                      [新建]  ★ pickPayMethod({free,ticket,diamond}, times, caps)
│   ├─ pityText.ts                         [新建]  保底进度文案（"还差 N 抽""下次必为 UP"）
│   └─ gridLayout.ts                       [新建]  useGridLayout 的纯函数版：cols/rows/gap
├─ src/machine/
│   ├─ drawFlowMachine.ts                  [新建]  idle→validating→requesting→revealing→settling→done / pending→retry / error
│   └─ revealTiming.ts                     [新建]  SSR 900 / SR 550 / R 320ms + SSR 前置铺垫 1100ms
├─ src/api/
│   ├─ index.ts                            [新建]  createApi(httpClient) → 各域 SDK
│   ├─ pool.ts  draw.ts  record.ts  card.ts  resource.ts  content.ts  compliance.ts  user.ts  auth.ts
│   └─ http.ts                             [新建]  HttpClient 接口（由 platform 注入实现）
├─ src/format/
│   ├─ time.ts                             [新建]  倒计时 / 相对时间 / Asia/Shanghai 日期
│   ├─ currency.ts                         [新建]  1,2800 → "12,800"；星尘后缀
│   └─ rate.ts                             [新建]  0.006 → "0.600%"（三位小数，避免抖动）
├─ src/constants/
│   ├─ errorCode.ts                        [新建]  与 01 §5.1 一一对应（含 30009~30015、40005）
│   ├─ currencyBizType.ts                  [新建]  流水业务类型 → 中文文案
│   ├─ events.ts                           [新建]  埋点事件名
│   └─ theme.ts                            [新建]  7 个 themeId + 默认值
└─ src/validate/
    └─ index.ts                            [新建]  zod → 表单校验规则派生（后台与用户端共用）
```

### 1.4 `packages/platform`（唯一允许条件编译的地方）

```
packages/platform/
├─ package.json                            [新建]
├─ src/index.ts                            [新建]  createPlatform() / getPlatform()
├─ src/types.ts                            [新建]  PlatformCapabilities / ThemeCapability / PayCapabilities
├─ src/adapters/
│   ├─ index.h5.ts                         [新建]  #ifdef H5
│   ├─ index.mp-weixin.ts                  [新建]  #ifdef MP-WEIXIN
│   ├─ index.app.ts                        [新建]  #ifdef APP-PLUS
│   ├─ request.ts                          [新建]  axios(H5) / uni.request(MP,APP)；超时 8s；GET 重试 1 次；**mock 拦截器挂这里**
│   ├─ storage.ts                          [新建]  小程序单 key ≤1MB 限制、超限 try/catch 降级
│   ├─ router.ts                           [新建]  to/replace/back/switchTab（小程序栈≤10）
│   ├─ dialog.ts                           [新建]  toast/confirm
│   ├─ animation.ts                        [新建]  playReveal(el, opts)
│   ├─ share.ts                            [新建]  onShareAppMessage / Web Share / 原生
│   ├─ login.ts                            [新建]  sms / wechat / password
│   ├─ pay.ts                              [新建]  ★ getPayCapabilities(): {free,ticket,diamond}（01 §6.5.1）
│   ├─ theme.ts                            [新建]  ★ applyTheme(themeId)：MP 侧只写 root class，禁 :root
│   ├─ haptics.ts                          [新建]  vibrateShort
│   ├─ layout.ts                           [新建]  breakpoint / contentWidth / isDesktop
│   └─ tracker.ts                          [新建]  sendBeacon / uni.request 批量
└─ src/env.ts                              [新建]  VITE_USE_MOCK 读取与校验
```

### 1.5 `packages/ui`（三端共用组件，只依赖 tokens + platform）

```
packages/ui/
├─ package.json                            [新建]
├─ src/base/
│   ├─ Button.vue                          [新建]
│   ├─ Tag.vue                             [新建]
│   ├─ Chip.vue                            [新建]
│   ├─ Toast.vue                           [新建]
│   ├─ Modal.vue                           [新建]
│   ├─ ConfirmModal.vue                    [新建]
│   ├─ SectionTitle.vue                    [新建]
│   ├─ EmptyState.vue                      [新建]
│   ├─ AsyncState.vue                      [新建]  loading / empty / error 三态包装
│   ├─ SafeArea.vue                        [新建]
│   ├─ ScrollContainer.vue                 [新建]  #ifdef MP 走 scroll-view
│   ├─ NavBar.vue                          [新建]
│   ├─ TabBar.vue                          [新建]
│   └─ PCNav.vue                           [新建]
├─ src/business/
│   ├─ CardPlaceholder.vue                 [新建]  ★ 矢量占位卡面（style+color）
│   ├─ CardArt.vue                         [新建]  ★ 卡面外壳（image → image，否则 Placeholder）
│   ├─ CardFace.vue                        [新建]  卡面 + 名称/称号/标语 + 新卡角标
│   ├─ RarityBadge.vue                     [新建]  星级点阵 + 稀有度标签
│   ├─ PityBar.vue                         [新建]
│   ├─ WalletChips.vue                     [新建]
│   ├─ PoolCard.vue                        [新建]
│   ├─ UpStage.vue                         [新建]
│   ├─ FilterBar.vue                       [新建]
│   ├─ ListItem.vue                        [新建]
│   ├─ StatBox.vue                         [新建]  + <StatGrid> 组合式布局
│   ├─ OddsTable.vue                       [新建]
│   ├─ TaskItem.vue                        [新建]
│   ├─ Countdown.vue                       [新建]
│   ├─ ThemePicker.vue                     [新建]
│   └─ ShareCard.vue                       [新建]
├─ src/styles/
│   ├─ index.scss                          [新建]  @import tokens.css + 基础重置
│   └─ mixins.scss                         [新建]  hairline / ellipsis / safe-bottom
└─ src/index.ts                            [新建]  显式导出（禁 export *，便于摇树）
```

### 1.6 `packages/api-mock`（M0 的唯一数据源）

```
packages/api-mock/
├─ package.json                            [新建]  name: @aichar/api-mock
├─ src/server.ts                           [新建]  ★ installMock(httpClient)：按路径表路由到 handler
├─ src/router.ts                           [新建]  [方法+路径] → handler 映射表（32+3 条，含 /draw/requests/{id}）
├─ src/store.ts                            [新建]  ★ 单一内存状态（钱包/保底/持有/任务/订单/流水/设置），刷新页面即重置
├─ src/seed.ts                             [新建]  从 fixtures 装载初始状态（钻石 12800 / 券 12 / 星尘 35 / 免费 1）
├─ src/rng.ts                              [新建]  ★ 确定性 PRNG（xorshift32，seed 可传），**禁止 Math.random**
├─ src/scenario.ts                         [新建]  ★ 强制场景参数解析：?force=ten-pity|up-guarantee|soft-pity|limit-closed|weak-net|warn-50|warn-100
├─ src/delay.ts                            [新建]  可配延迟（默认 120ms，弱网场景 3000ms + 首次 PENDING）
├─ src/handlers/
│   ├─ pool.ts                             [新建]  U01 bootstrap / U02 pools / U03 detail / U04 cards / U05 rates
│   ├─ draw.ts                             [新建]  ★ U06 execute / U07 batch / U08 requests/{id}（复用 shared/domain 保底逻辑）
│   ├─ record.ts                           [新建]  U09 records / U10 record detail / U11 stats
│   ├─ card.ts                             [新建]  U12 mine / U13 detail / U14 convert / U15 mark-read
│   ├─ resource.ts                         [新建]  U16 wallet / U17 ledger / U18 coupons / U19 items / U20 tasks / U21 claim / U22 shop / U23 redeem
│   ├─ content.ts                          [新建]  U24 announcements / U25 detail / U26 faq
│   ├─ compliance.ts                       [新建]  U27 status / U28 realname
│   ├─ user.ts                             [新建]  U29 share / U30 profile / U31 settings / U32 pity
│   └─ auth.ts                             [新建]  A01 login / A02 refresh / A03 logout（任意验证码通过）
├─ src/fixtures/
│   ├─ cards.json                          [新建]  38 张（16 SSR / 12 SR / 10 R），字段含 series/attr/color/style/title/tagline
│   ├─ pools.json                          [新建]  5 个（limited/permanent/beginner(50 次上限)/upcoming/ended）
│   ├─ rules.json                          [新建]  RULE-2026-11-01-v1.2：0.6%/5.1%/90/74/+6%/十连≥4★/UP50%
│   ├─ tasks.json                          [新建]  6 个（每日 3 + 成长 3）
│   ├─ shop.json                           [新建]  5 个（不限 / 每账号 1 / 未开放）
│   ├─ announcements.json                  [新建]  4 条（version/notice/event/compliance）
│   ├─ faq.json                            [新建]  7 条
│   └─ themes.json                         [新建]  7 套（仅 id/name/swatches，色值以 design-tokens 为准）
└─ src/types.ts                            [新建]  仅 re-export shared/schema 的 z.infer，**不新增字段**
```

### 1.7 `apps/user-uniapp`（29 页）

```
apps/user-uniapp/
├─ package.json                            [新建]
├─ vite.config.ts                          [新建]  uni 插件 + @aichar/* alias + stylelint
├─ index.html                              [新建]  H5 入口
├─ src/main.ts                             [新建]  createSSRApp + pinia + platform + mock 安装
├─ src/App.vue                             [新建]  全局主题根 + 安全区
├─ src/pages.json                          [新建]  ★ 29 页 + tabBar 4 项 + 分包 draw/history/resource + preloadRule
├─ src/manifest.json                       [新建]  三端 appid / 权限 / 分包优化 / 启动图
├─ src/uni.scss                            [新建]  @import @aichar/ui/styles
├─ src/pages/
│   ├─ splash/index.vue                    [新建] 页 1
│   ├─ login/index.vue                     [新建] 页 2
│   ├─ pool/index.vue                      [新建] 页 3
│   ├─ pool/detail.vue                     [新建] 页 4
│   ├─ draw/index.vue                      [新建] 页 5（分包 draw）
│   ├─ draw/result.vue                     [新建] 页 6（分包 draw）
│   ├─ draw/retry.vue                      [新建] 页 7（分包 draw）
│   ├─ history/index.vue                   [新建] 页 8（分包 history）
│   ├─ history/batch.vue                   [新建] 页 9（分包 history）
│   ├─ history/stats.vue                   [新建] 页 10（分包 history）
│   ├─ collection/index.vue                [新建] 页 11（tabBar）
│   ├─ collection/detail.vue               [新建] 页 12
│   ├─ collection/bag.vue                  [新建] 页 13（tabBar）
│   ├─ collection/convert.vue              [新建] 页 14
│   ├─ resource/shop.vue                   [新建] 页 15（分包 resource）
│   ├─ resource/wallet.vue                 [新建] 页 16（分包 resource）
│   ├─ resource/ledger.vue                 [新建] 页 17（分包 resource）
│   ├─ resource/tasks.vue                  [新建] 页 18（分包 resource）
│   ├─ resource/tickets.vue                [新建] 页 19（分包 resource）
│   ├─ resource/news.vue                   [新建] 页 20（分包 resource）
│   ├─ resource/news-detail.vue            [新建] 页 21（分包 resource）
│   ├─ compliance/odds.vue                 [新建] 页 22
│   ├─ compliance/help.vue                 [新建] 页 23
│   ├─ compliance/compliance.vue           [新建] 页 24
│   ├─ compliance/realname.vue             [新建] 页 25
│   ├─ mine/index.vue                      [新建] 页 26（tabBar）
│   ├─ mine/settings.vue                   [新建] 页 27
│   ├─ mine/themes.vue                     [新建] 页 28
│   └─ resource/share.vue                  [新建] 页 29（分包 resource）
├─ src/components/                         页面级组合（不进 ui 包）
│   ├─ DrawReveal.vue                      [新建] 十连逐张翻牌舞台（消费 machine + revealTiming）
│   ├─ ConsumeWarnModal.vue                [新建] 理性消费弹窗（服务端文案驱动，三出口）
│   ├─ IosPayBanner.vue                    [新建] iOS 小程序警示条（capability 驱动）
│   └─ StatsChart.vue                      [新建] 统计页图表（H5: echarts/core；MP: canvas 2d）
├─ src/stores/
│   ├─ app.ts                              [新建]  bootstrap / 启动态 / 全局 toast
│   ├─ user.ts                             [新建]  profile / wallet / settings
│   ├─ pool.ts                             [新建]  pools / current / pity
│   ├─ draw.ts                             [新建]  ★ 抽卡请求/结果/pendingRequest（弱网回查）
│   ├─ history.ts                          [新建]  游标分页
│   ├─ collection.ts                       [新建]  图鉴 / 筛选 / 收集率
│   ├─ item.ts  task.ts  shop.ts  ledger.ts  coupon.ts  news.ts    [新建] 资源域 6 个
│   ├─ settings.ts                         [新建]  ★ themeId 等
│   └─ compliance.ts                       [新建]  ★ caps / limits / warn 状态
├─ src/composables/
│   ├─ useTheme.ts                         [新建]  ★ themeId + class 计算（01 §1.6.2）
│   ├─ useGridLayout.ts                    [新建]
│   ├─ useRequest.ts                       [新建]  统一 loading/error/retry
│   └─ useShare.ts                         [新建]
├─ src/styles/
│   ├─ global.scss                         [新建]  page{} 兜底变量 + 基础排版
│   └─ breakpoints.scss                    [新建] <768 / 768~1023 / ≥1024
└─ src/static/
    ├─ logo.svg                            [新建]  矢量（占位 logo）
    └─ tabbar/*.svg                        [新建]  4 个 tab 图标（内联 SVG，不走字体）
```

### 1.8 `apps/admin-web`（M0 只做骨架）

```
apps/admin-web/
├─ package.json                            [新建]
├─ vite.config.ts                          [新建]
├─ index.html                              [新建]
├─ src/main.ts                             [新建]  Element Plus 按需引入
├─ src/App.vue  src/router/index.ts        [新建]
├─ src/views/Login.vue                     [新建]
├─ src/views/Dashboard.vue                 [M0 不做] 占位页
├─ src/views/pools/List.vue                [M0 不做] 占位
└─ src/api/http.ts                         [新建]  与用户端共用 @aichar/api-mock 或真实后端
```

> **M0 对后台的边界**：只要求"能启动、能登录、路由可达、占位页不报错"。后台正式功能在 M1。**理由**：M0 的价值是"29 页壳子可走查"，后台不阻塞它；但仓库结构必须一次立对，否则 M1 又要动 pnpm-workspace 与 tsconfig paths。

### 1.9 文件数量与工作量基线

| 包 / 应用 | 新建文件（约） | 说明 |
|---|---|---|
| `design-tokens` | 16 | 7 主题 JSON + 3 脚本 + 5 产物 |
| `shared` | 34 | schema 10 + domain 8 + machine 2 + api 10 + format/constants/validate 4 |
| `platform` | 18 | 16 个 adapter + 2 入口 |
| `ui` | 32 | 29 组件 + styles 2 + index 1 |
| `api-mock` | 26 | 9 handler + router/store/seed/rng/scenario/delay + 8 fixtures |
| `user-uniapp` | 62 | 29 页 + 4 组合组件 + 15 store + 4 composable + 配置 |
| `admin-web` | 9 | 骨架 |
| **合计** | **≈ 197** | 2 人 × 2 周（含联调） |

---

## 2. 原子组件清单（30 个）

**反推方法**：把 `prototype/js/ui.js`（266 行）+ `prototype/js/pages.js`（619 行）里出现的 UI 单元按"是否被 ≥2 个页面使用"和"是否承载交互"两个标准筛一遍，得到 27 个；再加 3 个 D12/D13 明确要求但原型没有独立实现的（`CardArt` 外壳、`ConfirmModal` 组件化、`AsyncState` 三态）。**没有为了凑数造组件**：像 `HubSection`、`Divider`、`Divider`、`Kbd` 这类只出现 1~2 次的装饰性结构，一律用 `SectionTitle` + 页面内样式解决。

### 2.1 分组总览

| 组 | 数量 | 组件 |
|---|---|---|
| A 基座 | 9 | Button、Tag、Chip、Toast、Modal、ConfirmModal、SectionTitle、EmptyState、AsyncState |
| B 布局导航 | 5 | SafeArea、ScrollContainer、NavBar、TabBar、PCNav |
| C 卡面与稀有度 | 5 | CardPlaceholder、CardArt、CardFace、RarityBadge、PityBar |
| D 业务块 | 11 | WalletChips、PoolCard、UpStage、FilterBar、ListItem、StatBox、OddsTable、TaskItem、Countdown、ThemePicker、ShareCard |

### 2.2 A 组：基座（9）

| 组件 | 关键 props | 事件 | 三端差异 | 来源 |
|---|---|---|---|---|
| `Button` | `type(primary\|ghost\|danger)` `size(sm\|md\|lg)` `block` `disabled` `loading` `icon` | `click` | H5 加 `:hover`/`focus-visible` 描边；小程序用 `catchtap` 防穿透；App 可选 `haptic` | `btn/primary/lg/sm`（30 次） |
| `Tag` | `text` `tone(new\|up\|limited\|info)` `size` | — | 无 | `tag/tag new` |
| `Chip` | `label` `value` `active` `icon` `disabled` | `click` | 无（钱包条与筛选共用） | `chip`（5 次） |
| `Toast` | `message` `duration=1600` `tone` | `close` | 小程序需 `position:fixed` 且避开 tabBar | `toast` |
| `Modal` | `visible` `position(center\|bottom)` `maskClosable` `lockScroll` | `update:visible` `close` | 小程序必须 `catchtouchmove` 防滚动穿透；H5 加 `Esc` | 原型内联 modal |
| `ConfirmModal` | `visible` `title` `desc` `costText` `banner?` `actions[{key,label,type,disabled,reason}]` | `action(key)` `close` | **iOS 小程序：不渲染 diamond 按钮 + 注入警示条**（由 `capabilities` 驱动，不写 `if(isIOS)`） | 新增（D12/D13 组件化要求） |
| `SectionTitle` | `title` `sub?` `more?` | `more` | 无 | `section-title`（**22 次，最高频**） |
| `EmptyState` | `icon?` `text` `actionText?` | `action` | 无 | `empty`（6 次） |
| `AsyncState` | `state(loading\|empty\|error\|ready)` `error` `emptyText` | `retry` | 无；内部 `Skeleton` 用 3 行灰块（H5 可加 shimmer，小程序关掉省性能） | 新增（D13 要求三态齐全） |

### 2.3 B 组：布局与导航（5）

| 组件 | 关键 props | 事件 | 三端差异 | 来源 |
|---|---|---|---|---|
| `SafeArea` | `bottom` `top` | — | H5 `env(safe-area-inset-bottom)`；App iOS 额外留 Home Indicator；小程序按 `statusBarHeight` 计算 | `status-bar`/safe-area 逻辑 |
| `ScrollContainer` | `height?` `refresher` `loadMore` | `refresh` `loadmore` | **小程序必须 `scroll-view`**（`100vh+overflow:hidden` 失效）；H5/App 原生滚动 | 页面根容器 |
| `NavBar` | `title` `back` `rightSlot` | `back` | **小程序自定义导航**（`navigationStyle:custom`）+ 胶囊避让；H5 桌面隐藏（用 PCNav） | `pc-top`/标题 |
| `TabBar` | `current` `items[4]` | `change` | 小程序用原生 `tabBar`（`pages.json`）而非组件；H5/App 用组件自绘 | `tabbar`（卡池/图鉴/背包/我的） |
| `PCNav` | `current` `items[7]` | `change` | 仅 `≥1024` 渲染（`layout.isDesktop`）；7 项：卡池/图鉴/背包/记录/商店/公告/公示 | `pc-nav`（7 项） |

### 2.4 C 组：卡面与稀有度（5）

| 组件 | 关键 props | 事件 | 三端差异 | 来源 |
|---|---|---|---|---|
| `CardPlaceholder` | `style(7 种)` `color` `rarity` `size` | — | 纯 SVG/CSS；小程序内联 SVG 用 `background-image:url("data:image/svg+xml,...")`，**单卡 DOM ≤20 节点** | `car-svg`（抽象为几何构图，**去题材化**） |
| `CardArt` | `image?` `style` `color` `rarity` `size` `showNew?` | `loadError` | `<image mode="aspectFill">`（小程序）vs `<img>`（H5）；失败一次即降级**不重试** | **新增（D12 强制）** |
| `CardFace` | `card` `owned` `count` `newFlag` `showMeta` | `click` | 桌面 hover 抬升 + 光晕（`@media (hover:hover)`）；移动端点击态 | `card-art`/`mini-face`/卡位 |
| `RarityBadge` | `rarity` `variant(dots\|label)` `showText` | — | 无 | `star-dots`/`tag` |
| `PityBar` | `pity{sinceLastSsr,hardAt,softActive,upReady,usedCount,totalLimit,closed}` `pool` | — | 无（宽度用百分比，不用定宽） | `pity`/`pity-top` |

### 2.5 D 组：业务块（11）

| 组件 | 关键 props | 事件 | 三端差异 | 来源 |
|---|---|---|---|---|
| `WalletChips` | `wallet{diamond,ticket,dust,freeToday}` `caps` `compact` | `clickChip(type)` | **`caps.diamond=false` 时不渲染钻石 chip**（不是 CSS 隐藏） | `wallet-bar` + `walletChips()` |
| `PoolCard` | `pool` `pity` `mode(list\|hero)` | `click` `draw` | 桌面双列网格；移动单列 | 首页卡池卡 |
| `UpStage` | `up5[]` `up4[]` | `clickCard` | 无（双卡并排，小程序宽度用 rpx） | `up-stage`/`up-pair` |
| `FilterBar` | `groups[{key,label,options[]}]` `modelValue` | `update:modelValue` | 桌面横排；移动横向滚动 `scroll-view` | `filter-bar`（3 次） |
| `ListItem` | `title` `desc` `meta` `right` `arrow` `disabled` | `click` | 无 | `list-item`（9 次） |
| `StatBox` | `label` `value` `sub?` `tone` `cols` | — | 无；`StatGrid` 用 `cols` 自适应（2/3/4） | `stat-box`（11 次）/`stat-grid` |
| `OddsTable` | `rates[]` `up5[]` `up4[]` `ruleVersion` `guaranteeText[]` | — | 无（`RateTable` 三端同一实现） | 公示页表格 |
| `TaskItem` | `task` `progress` `claimed` `action(goto\|claim)` | `claim` `goto` | 无 | `task-item` |
| `Countdown` | `endAt` `format(dhms\|dh)` | `expire` | 无；用服务端 `serverTime` 校正，不用本机时间直接算 | `countdown`（3 次） |
| `ThemePicker` | `themes[7]` `modelValue` | `update:modelValue` | **切换只改根 view class**（01 §1.6.2）；小程序禁 `:root` | `theme-row`/`theme-preview`/`swatches` |
| `ShareCard` | `card` `poolName` `qrUrl` | `save` `share` | 小程序 `canvas` 导出需用户手势触发；H5 用 DOM 截图；App 用原生分享图 | share 页 |

### 2.6 组件依赖方向（违反即返工）

```
design-tokens(dist/tokens.css)  ← 只被 ui/styles 引用
        ↓
packages/ui/base        （可依赖 tokens + platform）
        ↓
packages/ui/business    （可依赖 base + tokens + platform + shared/domain 纯函数）
        ↓
apps/user-uniapp/src/components   （页面级组合）
        ↓
src/pages/*             （只编排，不写视觉细节）
```

**四条 ESLint 自定义规则（M0 必须落地，否则一致性防线形同虚设）**

| 规则 | 拦截 | 理由 |
|---|---|---|
| `no-conditional-compile` | 业务代码出现 `#ifdef` | 条件编译只允许在 `packages/platform/adapters/*` 与 `pages.json`/`manifest.json` |
| `no-direct-card-art` | 页面直接引 `CardPlaceholder` 或裸 `<image :src="card…">` | D12：卡面只能通过 `CardArt` |
| `no-hex-color`（Stylelint） | 样式里出现 hex/rgb 字面量 | 主题一致性的根 |
| `no-root-selector-on-mp`（Stylelint） | 小程序样式出现 `:root` / `html` 选择器 | 01 §1.6.2：小程序变量挂 `page` 与 `.theme-xxx` |

---

## 3. 29 页实现顺序与依赖图

### 3.1 阶段划分（S0~S8，按依赖排，不按页面编号）

| 阶段 | 内容 | 产出 | 可并行 |
|---|---|---|---|
| **S0** 地基 | pnpm workspace、三端构建、`design-tokens` 7 主题 + 构建产物 + 对比度门禁、CI | `tokens.css` 可用；`build:mp-weixin` 能出包 | 与 S1 部分并行（tokens 先于 ui） |
| **S1** 契约与 mock | `shared/schema`（10 文件）+ `domain`（8 纯函数）+ `api-mock`（9 handler + 8 fixtures） | 32+3 条接口全部可 mock 返回且通过 zod `parse` | **与 S2 完全并行**（两人分头：一人 schema+mock，一人组件） |
| **S2** 基座与导航 | A 组 9 + B 组 5 = 14 个组件 | 组件 Storybook 式预览页（H5 单页 demo） | 与 S1 并行 |
| **S3** 卡面组 | C 组 5（Placeholder → CardArt → CardFace → RarityBadge → PityBar） | 卡面能按 7 种 style × 7 主题渲染 | 依赖 S2（Button/AsyncState） |
| **S4** 首页与详情 | 页 **1 启动 → 2 登录 → 3 卡池列表 → 4 卡池详情** + `WalletChips`/`PoolCard`/`UpStage`/`ConfirmModal` | 首屏链路通：能选池、能看到保底、能拉起确认弹窗 | 依赖 S1+S3 |
| **S5** 抽卡主流程 | 页 **5 演出 → 6 结果 → 7 弱网回查** + `DrawReveal` + `ConsumeWarnModal` | 单抽/十连全流程可走；含 50/100 拦截 | **关键路径**，依赖 S4 |
| **S6** 记录与收集 | 页 **8/9/10**（记录/批次/统计）∥ 页 **11/12/13/14**（图鉴/详情/背包/转化） + `FilterBar`/`ListItem`/`StatBox` | 两组可两人并行 | 依赖 S5（要真实抽卡数据）|
| **S7** 资源域 | 页 **15/16/17/18/19/20/21/29**（商店/钱包/流水/任务/券包/公告/公告详情/分享） | 8 页 + `TaskItem` | 依赖 S4（有了钱包就能进） |
| **S8** 合规与我的 | 页 **22/23/24/25**（公示/帮助/防沉迷/实名）∥ 页 **26/27/28**（我的/设置/主题）+ `OddsTable`/`ThemePicker` | 合规四页可直达；主题可切换 | 依赖 S0（tokens）+ S3 |
| **S9** 联调收口 | 分包与预下载、7 主题 × 3 端截图基线、包体测量、死链扫描、DoD 自检 | 通过 §6 全部验收 | 依赖 S4~S8 全部 |

> **S9 是独立阶段，不要塞进 S8**：截图基线与包体测量必须在"页面都定稿"之后做，否则重跑一次基线约 1 人日。

### 3.2 依赖图（Mermaid）

```mermaid
graph TD
    S0["S0 地基<br/>workspace + 7 主题 tokens + CI"]
    S1["S1 契约与 mock<br/>zod schema + domain 纯函数 + api-mock"]
    S2["S2 基座与导航<br/>A 组 9 + B 组 5"]
    S3["S3 卡面组<br/>Placeholder/CardArt/CardFace/Badge/PityBar"]
    S4["S4 首屏链路<br/>页 1→2→3→4"]
    S5["S5 抽卡主流程<br/>页 5→6→7 ★关键路径"]
    S6a["S6a 记录<br/>页 8/9/10"]
    S6b["S6b 收集<br/>页 11/12/13/14"]
    S7["S7 资源域<br/>页 15~21 + 29"]
    S8a["S8a 合规<br/>页 22/23/24/25"]
    S8b["S8b 我的<br/>页 26/27/28"]
    S9["S9 联调收口<br/>基线与包体"]

    S0 --> S2
    S1 --> S2
    S2 --> S3
    S3 --> S4
    S1 --> S4
    S4 --> S5
    S5 --> S6a
    S5 --> S6b
    S4 --> S7
    S0 --> S8a
    S3 --> S8a
    S3 --> S8b
    S6a --> S9
    S6b --> S9
    S7 --> S9
    S8a --> S9
    S8b --> S9
```

**关键路径（红线，任何延期直接压在交付上）**：
`S0 tokens → S2 基座 → S3 卡面 → S4 首屏 → S5 抽卡（含回查与拦截） → S9`

**可并行分支（3 条，可两人/三人分头）**：
1. S1 契约+mock（可与 S2 完全并行，互不阻塞）
2. S6a 记录 ∥ S6b 收集
3. S7 资源域 ∥ S8 合规+我的

### 3.3 每页的完成定义（DoD，逐页勾）

一页算"做完"，必须同时满足下面 6 条 —— **缺一条就是没做完，不允许标完成**：

| # | 条件 |
|---|---|
| 1 | 路由已在 `pages.json` 注册，且分包/预下载配置正确 |
| 2 | 三态齐全：`loading` / `empty` / `error`（用 `AsyncState`），**不允许只有成功态** |
| 3 | 数据来自 `api-mock`（对应 §5 矩阵的接口），**页面里没有一行 fixture 字面量** |
| 4 | 7 套主题下均无硬编码色（Stylelint 零告警）；`fresh` 下文字可读 |
| 5 | 三端（H5 / 小程序 / App）可打开且布局不溢出；PC 端 1440 视口无横向滚动条 |
| 6 | 交互闭环：本页的主按钮/主入口能跳到下一步（或给出明确 toast），不留死链 |

---

## 4. 7 套主题 token 的落地步骤

### 4.1 从 `css/themes.css` 抽取到 `themes/*.json` 的转换规则

| 步骤 | 规则 |
|---|---|
| 1 | 以 `[data-theme="x"]` 块为界，一个块 → 一个 `themes/x.json`；共 7 个块 → 7 个文件 |
| 2 | **只搬颜色类变量**（`--theme-*`、`--bg-*`、`--text-*`、`--accent*`、`--line*`、`--danger*`、`--success`、`--warning`、`--info`、`--rarity-*`、`--shadow*`、`--glow*`、`--grad-*`、`--scanline`、`--device-bezel`、`--sb-bg`、`--focus`），**约 50 个** |
| 3 | 尺寸/字阶/动效/层级/断点**不进主题文件**，全部进 `tokens.base.json`（否则 7 套主题会出现 7 份不同的字号） |
| 4 | 变量名做**统一映射**：`--bg-card` 这种"语义名"保留；`--theme-id`/`--theme-name` 不作为 CSS 变量输出，转为 JSON 的 `id`/`name` 字段 |
| 5 | `linear-gradient` / `radial-gradient` 原样保留为字符串值（CSS 变量可存整段渐变），**不要拆成起止色**——拆了会让"渐变停点调整"变成改代码 |
| 6 | 每个文件必须通过 `schema/theme.schema.json`：**变量名白名单 + 全部必填 + 颜色格式校验**，缺一个即构建失败 |
| 7 | `fresh` 不得直接抄 `themes.css`，**必须用 §4.4 修订值**（否则对比度门禁会失败） |
| 8 | 6 个深色主题当前实测全部通过门禁，**M0 不改它们的色值**（改动会牵动视觉基线，收益为零） |

### 4.2 构建产物与消费方式

```
design-tokens/scripts/build.ts
  themes/*.json + tokens.base.json
        ├─→ dist/tokens.css      :root{...默认 goldcloth} + 7 组 [data-theme="x"]{...}
        │                         + page{...} 兜底（小程序用）
        ├─→ dist/tokens.scss     变量镜像，供后台与旧样式引用
        ├─→ dist/uni-theme.json  { "fresh": { "--bg-0": "#f3f6f8", ... }, ... }
        ├─→ dist/card-styles.css 7 种 card.style 模板（纹样/边框/光效），只吃 --card-main
        └─→ dist/contrast-report.md  21 组 × 7 主题实测值（CI 附件）
```

| 端 | 消费方式 |
|---|---|
| H5 / App | `App.vue` 根节点 `:class="'theme-' + themeId"`；**不调 `documentElement.setAttribute`**（除非要做"浏览器 UI 色"，那属可选增强） |
| 微信小程序 | 同 H5（根 view class）；`global.scss` 里 `page{...}` 写默认主题兜底。**禁 `:root`** |
| 后台 admin-web | 只 import `tokens.scss` 的**色板部分**，布局用 px，不用 rpx |

### 4.3 主题切换与持久化

| 环节 | 做法 |
|---|---|
| 默认值 | `goldcloth`（与原型 `store.js` 的 `settings.theme` 一致；**注意 `themes.css` 里默认是 `star`，以 `store.js` 为准**） |
| 未登录 | 存 `platform/storage`，key `themeId` |
| 已登录 | 以 `U31 GET/PUT /user/settings` 为准；登录成功后用服务端值覆盖本地 |
| 切换时机 | 仅 `drawFlowMachine.state === 'idle'` 时允许切换（演出中换色会让动画错乱） |
| 切换成本 | 只改根节点 class，**不重载页面、不重新请求** |
| 校验 | 切换后跑一次"关键页截图 × 7 主题"基线（S9 统一做一次） |

### 4.4 `fresh` 主题修订值（直接替换，不要抄 themes.css）

| 变量 | 原型值 | **M0 使用值** | 复测 |
|---|---|---|---|
| `--accent` | `#1a9a96` | **`#0f7d79`** | 4.57 |
| `--grad-btn` | `#2abab4 → #158a86` | **`#14827d → #0b6a66`** | 白字 4.65 / 6.43 |
| `--grad-btn-2` | `#4a90e8 → #2260c8` | **`#2470cc → #1a4f9e`** | 白字 4.92 |
| `--warning` | `#d4a02a` | **`#8f6a12`** | 4.57 |
| `--rarity-3` | `#3a8ad0` | **`#1f5f9e`** | 5.26 / 4.51 |
| `--rarity-4` | `#8a4ad4` | **`#6a2fb0`** | 5.90 / 4.76 |
| `--rarity-5` | `#d4a02a` | **`#7d5a0c`** | 5.36 / 4.64 |
| `--success` | `#1a9a6a` | **`#127a52`** | 4.92 |
| `--danger` | `#e05252` | **`#b53232`** | 5.58 |
| `--accent-2` | `#2a7ae0` | **`#1f68c9`** | 4.98 |
| `--info` | `#2a7ae0` | **`#1f68c9`** | 4.98 |
| `--accent-3` | `#e07a3a` | **`#a8551a`** | 4.86 |
| `--text-3` | `#7a8c94` | **`#5c6f78`** | 4.84 |
| `--focus` | `#1a9a96` | **`#0f7d79`** | 4.57 |

**不动**：`--bg-0/1/2/3`、`--text-1`、`--text-2`、三个 `--rarity-*-bg`、`--shadow*`、`--glow*`、`--line*`、`--grad-hero`、`--grad-banner`。理由见 01 §1.6.3（"清新浅色"由底色承担，主色只承担文字与按钮）。

---

## 5. mock 数据契约清单

### 5.1 分层与文件

```
packages/api-mock/src/
├─ router.ts    [方法+路径] → handler，32 条 U 接口 + 3 条 A 接口，一条不缺（缺 = 页面必然编不过）
├─ store.ts     唯一内存状态：wallet / pity(3 组) / inventory / history / ledger / tasks / orders / items / settings / sessionCounter
├─ handlers/*   每个 handler 返回值必须 `Schema.parse(...)` 一遍（**在 mock 层就暴露字段错误**）
└─ fixtures/*   静态数据，被 seed.ts 装载一次
```

**四条硬约束**

| # | 约束 |
|---|---|
| 1 | handler 的返回类型只能来自 `shared/schema`（`z.infer`），**mock 里不许新增 schema 之外的字段**——否则接后端时页面会炸 |
| 2 | 抽卡 handler（`draw.ts`）**必须调用 `shared/domain/drawRule.ts` + `pity.ts`**，用 `rng.ts` 的确定性 PRNG（禁止 `Math.random`） |
| 3 | 状态要在 mock 内**真的变化**：抽完扣钱、保底推进、图鉴 +1、任务进度 +1、流水 +1 条、`user_card.count` 累加 |
| 4 | 支持"构造场景"参数，让 PM 一走查就能命中边界：`?force=ten-pity`（前 9 抽全 3★）、`up-guarantee`（歪一次后必 UP）、`soft-pity`（74 抽起）、`limit-closed`（新手池第 51 抽）、`weak-net`（首次返回 PENDING，1.5s 后 DONE）、`warn-50` / `warn-100`（直接跨阈值） |

### 5.2 29 页 × mock 接口矩阵

| 页 | 页面 | mock 接口（对应 01 §5.2 编号） | handler 文件 |
|---|---|---|---|
| 1 | 启动页 | U01, A02 | `pool.ts` / `auth.ts` |
| 2 | 登录 | A01, A02, A03 | `auth.ts` |
| 3 | 卡池列表 | U02, U30, U32 | `pool.ts` / `user.ts` |
| 4 | 卡池详情 | U03, U04, U32 | `pool.ts` / `user.ts` |
| 5 | 抽卡演出 | U06 | `draw.ts` |
| 6 | 结果总览 | U06, U07 | `draw.ts` |
| 7 | 弱网补单/回查 | **U08**, U06 | `draw.ts` |
| 8 | 抽卡记录 | U09 | `record.ts` |
| 9 | 批次详情 | U07 | `draw.ts` |
| 10 | 抽卡统计 | U11 | `record.ts` |
| 11 | 图鉴 | U12, U15 | `card.ts` |
| 12 | 卡牌详情 | U13 | `card.ts` |
| 13 | 背包 | U19 | `resource.ts` |
| 14 | 重复转化 | U13, U14 | `card.ts` |
| 15 | 兑换商店 | U22, U23 | `resource.ts` |
| 16 | 钱包/资源 | U16 | `resource.ts` |
| 17 | 货币流水 | U17 | `resource.ts` |
| 18 | 任务/免费抽 | U20, U21 | `resource.ts` |
| 19 | 券包 | U18 | `resource.ts` |
| 20 | 公告/活动 | U24 | `content.ts` |
| 21 | 公告详情 | U25 | `content.ts` |
| 22 | 概率公示 | U05 | `pool.ts` |
| 23 | 帮助/客服 | U26 | `content.ts` |
| 24 | 防沉迷与合规 | U27 | `compliance.ts` |
| 25 | 实名认证 | U27, U28 | `compliance.ts` |
| 26 | 个人中心 | U30, U11 | `user.ts` / `record.ts` |
| 27 | 设置 | U30, U31 | `user.ts` |
| 28 | 主题选择 | U01, U31 | `pool.ts` / `user.ts` |
| 29 | 分享卡片 | U29 | `user.ts` |

**覆盖率自检**：U01~U32 + A01~A03 = 35 条，上表引用 35/35，**无遗漏接口**；`record.ts` 与 `draw.ts` 各被 2~3 页复用，符合"接口按域、页面按需"的分法。

### 5.3 切换开关

```ts
// packages/platform/src/env.ts
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === '1'
// packages/platform/src/adapters/request.ts
if (USE_MOCK) installMock(httpClient)   // 只这一行差异
```

`.env.example`：`VITE_USE_MOCK=1`、`VITE_API_BASE=http://localhost:3000`。**页面与 store 里不允许出现 `if (USE_MOCK)`**。

---

## 6. 验收标准（可判定，逐条打勾）

### 6.1 结构与功能

| # | 标准 | 判定方式 |
|---|---|---|
| 1 | **29 页全部可达**，无 404 / 无白屏 / 无控制台报错 | 脚本遍历 `pages.json` 的 29 条路由，逐页 `goto` + 截图 + 收集 console error（必须 0 条） |
| 2 | **无死链**：每页主按钮/主入口都能跳到下一步 | `02 §3.2` 依赖图上的每条边，人工走查 + E2E 断言 |
| 3 | 每页三态齐全（loading/empty/error） | 用 `?force=empty` / `?force=error` 开关逐页验证 |
| 4 | 页面里 **0 行 fixture 字面量** | `grep -r "fixtures" apps/user-uniapp/src` 必须为空 |
| 5 | **35 条接口全部有 mock**，且返回值 100% 通过 `zod.parse` | `pnpm test:mock` 全绿（对每条 handler 断言 `Schema.parse(res)` 不抛错） |
| 6 | 抽卡流程可完整走通，**5 个边界全部命中**：① 十连保底（第 10 抽必出 4★）② UP 大保底（歪→下次必 UP）③ 新手池第 51 抽关闭态 ④ 弱网回查 `PENDING→DONE` ⑤ 理性消费 50/100 两次弹窗 + 三出口 | 用 `?force=` 五个场景各走一遍，截图留档 |
| 7 | `VITE_USE_MOCK` 一键切换，**页面零改动** | 切到 `=0` 后 `git diff` 只应有 `.env` 一行变化 |

### 6.2 视觉与主题

| # | 标准 | 判定方式 |
|---|---|---|
| 8 | **7 套主题可切换，且无残留硬编码色** | `pnpm lint:style` 零 hex 告警；另人工抽查 29 页 × 7 主题（重点看 `fresh`） |
| 9 | **7 套主题全部通过 WCAG 门禁（21 组 ≥4.5）** | `pnpm --filter @app/design-tokens test` 全绿，`contrast-report.md` 生成 |
| 10 | 小程序端**无 `:root` 依赖** | Stylelint `no-root-selector-on-mp` 零命中；真机切换主题后变量生效 |
| 11 | 卡面渲染：`image` 为空/404 时降级为几何占位且**不重试** | 断网 + 手动置空 `card.image` 各验一次 |
| 12 | 占位卡面**无任何可识别题材轮廓**（D12） | 视觉评审：只看 7 种 `style` 的占位图，不应能说出"这是什么东西" |

### 6.3 三端一致性

| # | 标准 | 判定方式 |
|---|---|---|
| 13 | **三端同一页同一主题截图 diff < 0.5%** | Playwright（H5 390 / 768 / 1440 三视口）+ 小程序 `miniprogram-automator` 截图 + App 真机截图；像素 diff 门禁 |
| 14 | PC 端 `≥1024` 用 7 项 PCNav + 1120px 居中；移动/小程序/App 用 4 项 TabBar | 三档视口截图 |
| 15 | 十连结果网格：桌面 **5×2**、移动/小程序/App **3×4** | 同上 |
| 16 | iOS 小程序：**确认弹窗不渲染钻石按钮**（不是隐藏）+ 警示条正确 | 小程序开发工具切 iOS 端 + 真机；DOM 检查该节点**不存在** |

### 6.4 包体与性能

| # | 标准 | 判定方式 |
|---|---|---|
| 17 | `npm run build:mp-weixin` **主包 ≤ 1.8MB**、总包 ≤ 5MB | 构建后读 `dist` 体积报告；CI 门禁 |
| 18 | H5 首屏 JS **< 200KB (gz)** | `vite build --report` |
| 19 | 卡面图片**包内 0 字节**（全 CDN） | 检查 `dist` 内图片体积统计 |
| 20 | 低端安卓机十连演出 **≥ 30fps** | 真机（红米 Note 系）录屏抽帧统计 |

### 6.5 交付物清单（M0 完成时必须有）

| # | 交付物 |
|---|---|
| 21 | 代码：`packages/{design-tokens,shared,platform,ui,api-mock}` + `apps/user-uniapp`（29 页）+ `apps/admin-web`（骨架），`main` 分支可 `pnpm i && pnpm dev:user` 直接跑起来 |
| 22 | 文档：`docs/02-frontend-shell-tasks.md`（本文）+ 更新后的 `01`（v1.4） |
| 23 | 报告：`dist/contrast-report.md`（7 主题 × 21 组）、三端截图基线目录（7 主题 × 关键页）、包体报告、死链扫描结果 |
| 24 | `README.md`：本地启动、mock 场景参数表（`?force=`）、目录说明、常见问题 |

---

## 附：工程师最容易做错的 3 个点

| # | 错误 | 正确做法 | 代价 |
|---|---|---|---|
| 1 | **把"主题"做成两套 CSS 类名硬切换**（`.theme-fresh .btn { background: ... }` 写一堆） | 主题只能通过 **CSS 变量**切换：变量在 `themes/*.json`，组件只写 `var(--accent)`。页面根 view 换 class 即可 | 一旦写死类名覆盖，第 3 套主题起就是指数级维护；且 `fresh` 的对比度门禁永远过不了（门禁校验的是变量值，不是覆盖规则） |
| 2 | **抽卡 mock 用 `Math.random()` 直接出结果** | mock 必须调 `shared/domain` 的真实保底纯函数 + 固定 seed | 保底进度条不动、十连保底/UP 大保底/新手池上限/弱网回查**五件事全部没法走查**，而它们恰好是 PM 首先点的 |
| 3 | **把卡面写成 `<image :src="card.image">`**（图省事） | 页面只引 `CardArt`，由它内部决定 `<image>` 还是 `CardPlaceholder` | 美术到位那天要改 29 个页面；且占位态没有统一外框，7 主题下视觉基线全部要重做 |
