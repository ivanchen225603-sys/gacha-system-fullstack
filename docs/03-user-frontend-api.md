> **状态：历史文档（M0 阶段，已完成其历史使命）。**
> 文中「默认走 mock、尚未对接真实后端」描述的是 2026-11 上旬的 M0 状态。
> 当前默认链路是真实 HTTP → NestJS（见根 `README.md`「先看这条闭环」）。
> 保留本文仅作接口设计参考，不代表当前实现。

# 用户端接口约定与 Mock 切换说明

本工程页面**不直接请求 HTTP**。所有读写都经过 `apps/user-uniapp/src/api/index.ts`（函数名、入参、返回值由 `@aichar/shared/schema` 的 zod 校验）。当前默认走 `packages/api-mock` 的进程内 Mock，**尚未对接真实后端**。

抽卡结算、钱包余额、保底进度必须以服务端为准。替换真实接口后，请删除或停用客户端对 `rollOne` / `rollTen` 的任何直接调用；页面只消费接口返回的 `cards[]`、`wallet`、`pity`。

## 如何从 Mock 切到真实后端

全仓库只有一处开关，写在 `apps/user-uniapp` 的环境变量里（`.env` / `.env.development` / `.env.production`，模板见 `.env.example`）：

```
# 1 = 进程内 mock；0 = 请求发往 VITE_API_BASE
VITE_USE_MOCK=0
VITE_API_BASE=https://your-api.example.com
```

实现位置：

- 开关读取：`packages/platform/src/env.ts`（必须写字面量 `import.meta.env.VITE_USE_MOCK`，否则 Vite 不会内联）
- 拦截：`packages/platform/src/adapters/request.ts` 中唯一的 `if (USE_MOCK)`
- Mock 路由：`packages/api-mock/src/router.ts`
- 页面封装：`apps/user-uniapp/src/api/index.ts`

同事接入时：保持函数名、路径、字段与 `@aichar/shared/schema` 一致，把 `VITE_USE_MOCK` 设为 `0` 并填写网关地址即可，**不必改页面代码**。鉴权建议：`Authorization: Bearer <token>`。时间戳按毫秒；展示时用 Asia/Shanghai。

## 首版规则口径（Mock 已对齐）

| 项 | 口径 |
|---|---|
| 稀有度 | `5` SSR、`4` SR、`3` R、`2` N |
| 基础概率 | SSR 0.600%、SR 5.100%、R 24.300%、N 70.000% |
| 硬保底 | 90 抽必出 SSR |
| 软保底 | 自第 **74** 抽起，SSR 出率在 0.600% 上 **每抽 +6%** |
| 十连 / 间隔保底 | 每 10 抽必出 SR 及以上（跨单抽/十连计数） |
| UP 大保底 | 限定池 SSR 未出 UP，则下次 SSR 必为当期 UP |
| 重复转化（D6） | N / R / SR / SSR = **5 / 20 / 100 / 500** 钻，星尘 1 / 2 / 8 / 20 |
| 单抽 / 十连 | 160 / 1600 钻石，或 1 / 10 张券；有券时默认优先用券 |
| iOS 小程序 | 禁止钻石支付，仅免费抽 / 券抽（运行时能力矩阵，不是构建期开关） |

配置数据在 `packages/game-config`（`cards.json` / `pools.json` / `rules.json` 等），Mock 与将来的服务端应读同一份，避免口径漂移。

## 卡面资源

本项目的卡面**不绑任何第三方 IP**：所有卡面走 `packages/ui/src/card/CardPlaceholder.vue` 的几何 / 抽象占位。
（早期原型阶段曾使用第三方插画素材，已从仓库删除，原文件备份在仓库之外。）

## 接口一览

路径以 `api-mock` 路由为准（建议网关前缀 `/api/v1`）。更完整的字段见 `@aichar/shared/schema`。

### 启动 / 账户

| 页面封装 | 建议 HTTP | 说明 |
|---|---|---|
| `fetchBootstrap` | `GET /app/bootstrap` | 主题、公告、规则 |
| `login` | `POST /auth/login` | |
| `logout` | `POST /auth/logout` | |
| `refreshToken` | `POST /auth/refresh` | |
| `fetchProfile` | `GET /user/profile` | |
| `updateSettings` | `PUT /user/settings` | 主题、减弱动画、震动等，主题需持久化 |
| `submitRealname` | `POST /compliance/realname` | 示意，不上传证件影像 |

### 卡池 / 抽卡

| 页面封装 | 建议 HTTP | 说明 |
|---|---|---|
| `fetchPools` | `GET /pools` | 分组由服务端给出；列表项含 `coverUrl`、`upPreview` |
| `fetchPoolDetail` | `GET /pools/:code` | 含保底进度 |
| `fetchPoolCards` | `GET /pools/:code/cards` | 卡池内容（未获得为剪影） |
| `fetchPoolRates` | `GET /pools/:code/rates` | 带规则版本的概率公示 |
| `executeDraw` | `POST /draw/execute` | 幂等请求号；新请求需携带展示时的 expectedPoolVersion，缺失/过期不扣款；弱网可返回 PENDING |
| `fetchDrawRequest` | `GET /draw/requests/:id` | 回查同一请求，不得重复扣费 |
| `fetchDrawBatch` | `GET /draw/batches/:id` | |
| `fetchDrawRecords` | `GET /draw/records` | |
| `fetchDrawStats` | `GET /draw/stats` | `byRarity` 含 r2/r3/r4/r5 |

抽卡结果 `DrawnCard` 需带 `imageUrl` / `thumbUrl`（可为空，前端降级占位）。

### 收集 / 资源 / 合规

| 页面封装 | 建议 HTTP | 说明 |
|---|---|---|
| `fetchMyCards` / `fetchCardDetail` / `convertCards` | `GET /cards`、`GET /cards/:id`、`POST /cards/convert` | 转化收益按上表 |
| `fetchWallet` / `fetchLedger` | `GET /user/wallet`、`GET /user/currency/ledger` | 钱包页无充值入口 |
| `fetchShop` / `redeem` | `GET /shop/items`、`POST /shop/redeem` | |
| `fetchTasks` / `claimTask` | `GET /tasks`、`POST /tasks/:id/claim` | |
| `fetchCoupons` | `GET /user/coupons` | |
| `fetchAnnouncements` / `fetchAnnouncement` | `GET /announcements`、`GET /announcements/:id` | |
| `fetchShareCard` | `GET /share/card` | |
| `fetchFaq` / `fetchCompliance` | `GET /faq`、`GET /compliance/status` | |

走查可用查询参数 `?force=`（仅 Mock）：`ten-pity`、`up-guarantee`、`soft-pity`、`limit-closed`、`weak-net`、`warn-50`、`warn-100`、`empty`、`error`。
