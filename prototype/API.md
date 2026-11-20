# AICar 用户端 API 接口清单（原型 Mock）

本原型**不接入真实后端**。页面与交互一律通过 `js/api.js` 的异步方法读写数据；当前实现是内存 + `localStorage`（键名 `aicar-prototype-v1`）的 Mock。

同事若要替换为真实接口：保持函数名、入参与返回 Promise 的字段不变，将 `js/api.js` 内的实现改为 `fetch` / 封装 HTTP 客户端即可。抽卡、钱包、保底必须以服务端权威结算为准，客户端不得自行改写余额或出货。

所有方法均返回 `Promise`，失败时 `throw Error`，并带 `error.code`。

## 约定

| 项 | 说明 |
|---|---|
| 基准路径（建议） | `/api/v1` |
| 鉴权 | `Authorization: Bearer <token>`（Mock 仅用 `state.loggedIn`） |
| 时间 | 展示用 `YYYY-MM-DD HH:mm:ss`，卡池起止为 ISO 8601 且含 `+08:00` |
| 稀有度 | `5` SSR、`4` SR、`3` R、`2` N |
| 转化（D6） | N / R / SR / SSR = **5 / 20 / 100 / 500** 钻石，另附星尘 1 / 2 / 8 / 20 |
| 软保底（D7） | 自第 **74** 抽起，SSR 出率在 0.600% 上 **每抽 +6%**，第 90 抽硬保底必出 |
| 十连保底 | 每 10 抽必出 SR（4 星）及以上 |
| UP 大保底 | 限定池 SSR 未出 UP 则下次 SSR 必为当期 UP |
| iOS 小程序 | 禁止钻石支付，仅免费抽 / 券抽 |

## 接口一览

### 启动 / 账户

| 方法 | 建议 HTTP | 入参 | 返回 | 说明 |
|---|---|---|---|---|
| `getBootstrap()` | `GET /app/bootstrap` | — | `{ themes, defaultTheme, announcements, activePools, rule, convert }` | 启动页拉取主题、公告、规则 |
| `login({ method, phone, code })` | `POST /auth/login` | `method`: `phone` / `wx` / `os` | `{ user, wallet }` | 验证码在原型中任意 6 位即可 |
| `logout()` | `POST /auth/logout` | — | `{ ok }` | |
| `getProfile()` | `GET /user/profile` | — | `{ user, wallet, settings }` | |
| `updateSettings(patch)` | `PUT /user/settings` | 部分设置字段 | `{ settings }` | 主题、减弱动画、震动等 |
| `submitRealname({ name, idNo, underage })` | `POST /compliance/realname` | 证件信息（示意，不上传） | `{ user }` | |

### 卡池 / 抽卡

| 方法 | 建议 HTTP | 入参 | 返回 | 说明 |
|---|---|---|---|---|
| `getPools()` | `GET /pools` | — | `{ active, upcoming, ended }` | 分组由服务端给出 |
| `getPool(poolId)` | `GET /pools/:code` | 卡池 id | `{ pool, pity, wallet }` | 含保底进度 |
| `getOdds(poolId)` | `GET /pools/:code/rates` | 卡池 id | `{ pool, rule }` | 带规则版本的概率公示 |
| `executeDraw({ poolId, count, pay, iosMP })` | `POST /draw/execute` | `count` 1 或 10；`pay` 为 `free` / `ticket` / `diamond` | `{ batch, timeout? }` | Mock 在「模拟弱网」开启时预扣后返回 `timeout: true`，不写入历史 |
| `resolveRequest(requestId)` | `GET /draw/requests/:id` | 请求号 | `{ batch }` | 回查同一请求，**不会重复扣费** |
| `getHistory({ poolId })` | `GET /draw/records` | 可选卡池过滤 | `{ batches }` | |
| `getBatch(batchId)` | `GET /draw/batches/:id` | 批次 id | `{ batch }` | |
| `getStats()` | `GET /draw/stats` | — | `{ items, history, inventory }` | 客户端据此汇总展示 |

### 收集

| 方法 | 建议 HTTP | 入参 | 返回 |
|---|---|---|---|
| `getGallery()` | `GET /cards` | — | `{ cards, inventory }` |
| `getCard(cardId)` | `GET /cards/:id` | 卡牌 id | `{ card, inventory, convert }` |
| `getBag()` | `GET /cards/mine` | — | `{ items, wallet }` |
| `convertCard(cardId)` | `POST /cards/convert` | 卡牌 id（须持有 >1） | `{ convert, inventory, wallet }` |

### 资源 / 运营

| 方法 | 建议 HTTP | 入参 | 返回 |
|---|---|---|---|
| `getWallet()` | `GET /user/wallet` | — | `{ wallet }` |
| `getLedger()` | `GET /user/currency/ledger` | — | `{ ledger }` |
| `getShop()` | `GET /shop/items` | — | `{ items, wallet }` |
| `redeem(itemId)` | `POST /shop/redeem` | 商品 id | `{ wallet, item }` |
| `getTasks()` | `GET /tasks` | — | `{ tasks, progress }` |
| `claimTask(taskId)` | `POST /tasks/:id/claim` | 任务 id | `{ reward, wallet }` 或 `{ needGoto }` |
| `getTickets()` | `GET /user/coupons` | — | `{ tickets, coupons }` |
| `getNews()` | `GET /announcements` | — | `{ announcements }` |
| `getNewsDetail(id)` | `GET /announcements/:id` | 公告 id | `{ news }` |
| `getShare({ poolId, batchId })` | `GET /share/card` | 卡池 / 批次 | `{ pool, batch, user }` |
| `getThemes()` | （可并入 bootstrap / settings） | — | `{ themes, current }` |
| `setTheme(id)` | `PUT /user/settings` | 主题 id | `{ theme }` |
| `getHelp()` | `GET /faq` | — | `{ faq }` |
| `getCompliance()` | `GET /compliance/status` | — | `{ rule, realname }` |

## 抽卡结算要点（Mock 与文档对齐）

实现位于 `js/gacha.js`，由 `Api.executeDraw` 调用：

1. **基础概率**：SSR 0.600%，SR 5.100%，R 24.300%，N 70.000%。
2. **软保底（D7）**：`pityCount >= 74` 时，`p(SSR) = min(1, 0.006 + (pityCount - 73) * 0.06)`；第 90 抽为 1。
3. **硬保底**：90 抽必出 SSR，计数清零。
4. **十连 / 10 抽保底**：至少一张 SR+。
5. **转化（D6）**：仅对已拥有的重复自动转化；新品只入背包。
6. **支付**：单抽 160 / 十连 1600；同时持有券时确认框默认识券；免费次数仅用于单抽；iOS 小程序禁用钻石。

替换真实后端时，请删除客户端的 `Gacha.rollOne` / `rollTen` 调用，改为使用接口返回的 `batch.items` 与更新后的 `wallet` / `pity`。
