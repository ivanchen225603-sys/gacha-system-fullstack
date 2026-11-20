# @aichar/api-server

抽卡系统中台服务端。NestJS 11 + TypeScript，`tsx` 直跑（无编译步骤）。

**实现范围**：用户端 32 条（U01~U32）+ 鉴权 3 条（A01~A03）+ 后台 17 项（B01~B17，共 28 个路由）。
契约唯一真源是 `@aichar/shared/schema`（zod），服务端出参逐个 `Schema.parse()`，
所以"前端能编译"与"后端能返回"是同一份定义保证的，不存在两套类型漂移。

历史 PR #1 状态：`typecheck` 0 报错 · `vitest` **125/125**（含 PostgreSQL 双实例与 Redis 令牌桶；未配置 `TEST_DATABASE_URL` / `TEST_REDIS_URL` 时这两组自动跳过）· 52 条接口全部可调。默认仍是内存仓储，设 `STORE_DRIVER=pg` 后同一套业务代码走 PostgreSQL。

---

最新求职演示入口和本轮核验结果见[根目录 README](../../README.md)。默认 API 仅监听 `127.0.0.1`；如需容器内部监听所有接口，应显式设置 `API_HOST=0.0.0.0`，不要将模拟登录服务公开。

## 一、跑起来

```bash
# 仓库根目录
pnpm install
pnpm --filter @aichar/api-server dev      # 默认 3000 端口，热重载
PORT=3518 pnpm --filter @aichar/api-server start   # 换端口、不热重载
```

不建 `.env` 时无外部依赖：内存仓储 + 内存限流，不需要 PostgreSQL / Redis / Kafka 就能跑通全部接口。
联调真实前后端时复制 `apps/api-server/.env.example` 为 `.env`（`.env` 不入库），按下一节把 `STORE_DRIVER=pg` 和 `RATE_LIMIT=redis` 接上。
生产形态的 MySQL DDL、Redis Lua、Kafka 消费端**不在本仓库的构建链路里**，已移到
[`docs/reference/legacy-mysql-lua/`](../../docs/reference/legacy-mysql-lua/README.md) 作为设计参考；
本仓库实际落地的是 PostgreSQL + outbox（无 Kafka 时同步落库，接口不变）。

演示账号（仅 development/test，短信/密码/微信均为模拟验证，其他环境拒绝登录）：`13800008888` + 任意 4~6 位验证码（`SEED=0` 时不再播种）。
后台账号：`admin / admin123`（超管）、`ops / ops123`（运营）。

用户端切到这个服务：`apps/user-uniapp` 设 `VITE_USE_MOCK=0`、`VITE_API_BASE=http://127.0.0.1:3000`（见该包 `.env.example`）。

### 本地 PostgreSQL 与 Redis

本机口径（Windows + WSL，也适用于一台 Linux）：

| 组件 | 地址 | 库 | 说明 |
| --- | --- | --- | --- |
| PostgreSQL | `127.0.0.1:5432`，角色 `aichar` | 业务库 `aichar`，测试库 `aichar_test` | WSL 里的 PostgreSQL；Windows 侧经 localhost 转发 |
| Redis | `127.0.0.1:6379` | **db 9** 业务，**db 15** 测试 | db 0 / 1 / 5 有别的数据，**禁止 FLUSHDB / FLUSHALL** |

```bash
# 业务库（示例口令，按本机修改；不要把真实 .env 提交）
# apps/api-server/.env
STORE_DRIVER=pg
DATABASE_URL=postgres://aichar:<password>@127.0.0.1:5432/aichar
SEED=1
REDIS_URL=redis://127.0.0.1:6379/9
REDIS_PREFIX=aichar:
RATE_LIMIT=redis
JWT_KEYS=k1:<至少32位随机串>

pnpm --filter @aichar/api-server db:migrate       # 幂等建表 + 演示种子
pnpm --filter @aichar/api-server db:reset-demo    # 只清空演示账号 u_10001 再播种
pnpm --filter @aichar/api-server start

# 集成测试（会 DROP aichar_test 的 public schema，库名必须含 test）
TEST_DATABASE_URL=postgres://aichar:<password>@127.0.0.1:5432/aichar_test \
TEST_REDIS_URL=redis://127.0.0.1:6379/15 \
  pnpm --filter @aichar/api-server test

# 真的起两个进程打同一账号（读 .env 的 DATABASE_URL / REDIS_URL）
pnpm --filter @aichar/api-server check:multiprocess
```

Redis 键一律带前缀 `aichar:`（测试进程用 `aichar-test:<pid>:`，结束时只 `DEL` 自己的键）。限流是令牌桶，抽卡同时受「每用户」「每 IP」约束，超出返回 HTTP 429 + `ERROR_CODE.TOO_FREQUENT`（10002）。抽卡结算在 PostgreSQL 事务里对用户加 `pg_advisory_xact_lock`，余额、保底、幂等键与 `event_outbox` 同事务提交；没有 Kafka 时 outbox 就是异步落库的替身，以后加 relay 即可。

---

## 报价版本与旧客户端迁移

新抽卡请求必须携带 `expectedPoolVersion`，值来自本次向用户展示的 `GET /api/v1/pools/:id` 响应 `poolVersion`，不能在提交时偷偷获取新版价格并直接重试。缺失或版本过期时返回配置错误且不扣款；客户端应刷新展示，等待用户重新确认。

已结算的同一用户 / requestId 仍先返回原结果，因此历史请求即使没有版本字段，也能安全幂等回放。旧客户端发起新的无版本抽卡会被拒绝，需要升级；不再保留静默按当前价格扣款的兼容行为。传输 schema 保留字段可选，仅为接收历史幂等重放，并不表示新请求可以省略。

## 二、接口总表

统一响应包络（除 HTTP 状态码外，成功失败同构）：

```json
{ "code": 0, "message": "ok", "data": {}, "traceId": "...", "serverTime": 1763000000000 }
```

**状态码口径**（这是刻意设计，不是随手写的）：
业务错误一律 **HTTP 200** + 非 0 `code`；只有三种情况用 4xx ——
`401` 未登录/凭证失效、`403` 无权限（含用户 token 打后台）、`429` 限流。
理由：前端三端（web / 小程序 / app）对 4xx 有各自的默认拦截行为（小程序会弹原生错误、
uniapp 的 `request` 失败回调会吞掉 body），一旦用 4xx 表达业务错误，
"抽卡券不足"这类本应正常提示的状态会变成三端三套异常处理。

| 编号 | 方法与路径 | 说明 |
| --- | --- | --- |
| A01 | `POST /api/v1/auth/login` | 短信登录，返回 access/refresh + 是否新用户 |
| A02 | `POST /api/v1/auth/refresh` | 刷新令牌 |
| A03 | `POST /api/v1/auth/logout` | 注销（幂等） |
| U01 | `GET /api/v1/app/bootstrap` | 启动聚合：用户/钱包/未读/红点/开关 |
| U02 | `GET /api/v1/pools` | 卡池列表（open/upcoming/ended/closed 四组） |
| U03 | `GET /api/v1/pools/:code` | 卡池详情（含 UP 预览、剩余时间） |
| U04 | `GET /api/v1/pools/:code/cards` | 卡池卡牌（游标分页） |
| U05 | `GET /api/v1/pools/:code/rates` | 概率公示（综合概率 + 保底规则） |
| U06 | `POST /api/v1/draw/execute` | **抽卡**（单抽/十连，幂等） |
| U07 | `GET /api/v1/draw/batches/:batchId` | 批次详情（只能看自己的） |
| U08 | `GET /api/v1/draw/requests/:requestId` | 抽卡请求状态（PENDING/DONE/FAILED 三态） |
| U09 | `GET /api/v1/draw/records` | 抽卡记录（按稀有度/卡池/UP 筛选） |
| U10 | `GET /api/v1/draw/records/:recordId` | 记录详情（含审计字段） |
| U11 | `GET /api/v1/draw/stats` | 抽卡统计（稀有度分布、保底进度） |
| U12 | `GET /api/v1/cards/mine` | 我的图鉴（含未拥有占位） |
| U13 | `GET /api/v1/cards/:cardId` | 卡牌详情 + 获得记录 |
| U14 | `POST /api/v1/cards/convert` | 多余卡牌分解为星尘 |
| U15 | `POST /api/v1/cards/mark-read` | 新卡标记已读 |
| U16 | `GET /api/v1/user/wallet` | 钱包（钻/券/星尘 + 今日免费次数） |
| U17 | `GET /api/v1/user/currency/ledger` | 货币流水（游标分页） |
| U18 | `GET /api/v1/user/coupons` | 我的券 |
| U19 | `GET /api/v1/items/mine` | 背包（徽章/自选卡/头像框/券包） |
| U20 | `GET /api/v1/tasks` | 任务列表（进度 + 红点数） |
| U21 | `POST /api/v1/tasks/:taskId/claim` | 领取任务奖励（幂等）；body **必须带 `requestId`（≥8 字符）** |
| U22 | `GET /api/v1/shop/items` | 商店商品 |
| U23 | `POST /api/v1/shop/redeem` | 兑换（幂等，扣款 + 发货同事务） |
| U24 | `GET /api/v1/announcements` | 公告列表 |
| U25 | `GET /api/v1/announcements/:id` | 公告详情（读即标已读） |
| U26 | `GET /api/v1/faq` | 常见问题 |
| U27 | `GET /api/v1/user/profile` | 个人资料 |
| U28 | `PUT /api/v1/user/settings` | 设置（部分更新） |
| U29 | `GET /api/v1/share/card` | 分享卡（未拥有则 403） |
| U30 | `GET /api/v1/compliance/status` | 实名与防沉迷状态 |
| U31 | `POST /api/v1/compliance/realname` | 提交实名 |
| U32 | `GET /api/v1/user/pity` | 保底进度（全部卡池） |
| B01 | `POST /admin/v1/auth/login` | 后台登录（`platform:'admin'` 的独立 token） |
| B02~B09 | `admin/v1/pools*` `admin/v1/cards*` `admin/v1/guarantee-rules*` `*/weights` `*/schedule` `*/simulate` `*/publish` `*/versions` | 卡池/卡牌/规则 CRUD、权重编辑、排期、模拟、发布、版本 |
| B10~B16 | `admin/v1/draw/records` `*/replay` `stocks*` `dashboard/overview` `dashboard/realtime` `audit-logs` | 流水查询、**一键重放**、库存、看板、实时指标、审计 |
| B17 | `admin/v1/users*` `admin/v1/roles*` | 后台账号与 RBAC（13 个权限点） |

> U29 需要图鉴里有卡才不返回 403；种子已放入 4 张卡避免"永远 403"。

**U12 的 `summary` 是全量口径、与筛选解耦**（这一点容易被前端写错）：
`total` = 配置全部卡牌数、`owned` = 该用户拥有的**种数**、`byRarity` = 各档已拥有种数，
三者**都不受 `rarity/series/isNew` 影响**；筛选后的结果条数看 `paged.total`。
原实现把 `owned` 算成了筛选后的行数（`total` 却是全局），后果是前端用
`total - owned` 画"未获得剪影"时，筛 SSR 会让剪影从 42 格暴涨到 45 格、
收集率显示成 `1/46`。已修，并加了用例钉住"筛选前后 `summary` 必须完全相同"。

**前端对接易踩的点**（都是实测过的，不是推测）：

- **只有 5 个写接口要求 `requestId`（≥8 字符）**：U06 抽卡、U14 分解、U21 领奖、
  U23 兑换、U31 实名。其余写接口（U15 标记已读、U25 读公告、U28 改设置、U29 分享、
  A01~A03、全部后台接口）**不接受**这个字段。漏传 → `10001 参数校验失败`，
  这个码极易被误读成"后端有 bug"或"任务不能领"。
- **幂等语义按域不同，不能套用**：U06/U14/U23 是**同 `requestId` 回放首次结果**；
  U21 领奖与 U22 商品列表则是**按业务态幂等**（同一任务一个周期只可能领一次，
  换 `requestId` 也返回首次结果）。所以"换 requestId 再领一次"看到余额不变是正确行为。
- 业务态错误码分开看：`30012` 任务未完成、`10003` 任务不存在/已下架、
  `30013/30014` 已领取/库存不足。
- 业务错误一律 HTTP 200 + 非 0 `code`（见上文口径），不要用 `status !== 200` 判断请求成败。

---

## 三、目录与职责

```
src/
├─ main.ts                 装配：trace → CORS → 全局拦截器/过滤器（不设全局前缀，两套路由并存）
├─ app.module.ts           13 个业务模块 + APP_GUARD(AuthGuard)
├─ core.module.ts          @Global：StoreService / ViewService / AssetService / UserLock
├─ common/
│  ├─ envelope.ts          包络构造、nowTs、todayKey（★ 东八区切日）
│  ├─ response.interceptor.ts  唯一一处"成功一律 200"
│  ├─ exception.filter.ts  异常 → 包络（业务错误 200，鉴权 401/403）
│  ├─ auth.guard.ts        全局守卫 + @CurrentUser / @CurrentAuth
│  └─ validate.ts          parseOrThrow（zod → 10001）
├─ infra/
│  ├─ store.ts             MemoryStore（全部实体 Map）—— 生产替换点
│  ├─ seed.ts              演示账号种子（含 DEMO_WALLET 常量）
│  ├─ rule.ts              从 @aichar/game-config 派生服务端生效规则
│  ├─ asset.service.ts     ★ 资产唯一写入口（钱包/图鉴/流水/任务）
│  ├─ view.service.ts      配置 → DTO 翻译层（池摘要、保底进度、货币快照）
│  └─ metrics.ts           环形缓冲，供后台 B15 实时指标
├─ modules/<域>/           每个域：controller + service + module（+ schema）
└─ lock/user-lock.ts       ★ 用户级串行锁（等价 Redis 单 slot）
```

`deploy/` 下**只剩一个文件**：`schema.pg.sql`（现网表结构，被 `src/infra/pg/database.ts` 读取）。
旧的 MySQL / Lua / Kafka 参考实现已移到 [`docs/reference/legacy-mysql-lua/`](../../docs/reference/legacy-mysql-lua/README.md)，
不参与编译，也不再有任何 npm script 指向它。

---

## 四、几个必须知道的实现决定

### 1. `tsx`(esbuild) 不产出 `design:paramtypes`，构造器必须显式 `@Inject`

这不是风格问题。Nest 的类型推导式 DI 依赖 `emitDecoratorMetadata` 写出的元数据，
而 esbuild 不实现它 —— 结果是 `Reflect.getMetadata('design:paramtypes', DrawService)`
返回 `undefined`，Nest 按"0 个参数"实例化，所有依赖静默变成 `undefined`
（不是启动报错，而是运行到才 `Cannot read property of undefined`）。
本项目全部 33 个 `@Injectable()`/`@Controller` 均显式写出 `@Inject(Type)`。
**新增类时同样要写，漏了不会在编译期被发现。**

### 2. 抽卡的并发正确性靠"用户级锁 + 锁内纯同步代码"

`UserLock.run(userId, fn)` 把同一用户的任务排队，`fn` 内部**没有任何 `await`** ——
读保底 → 判保底 → 抽 → 写保底 是一个不可分割的临界区。
这把 Redis Lua 的原子性用语言层等价复刻了：不会有"同一抽出两次硬保底"。

### 3. 判定顺序不能调换

`幂等 → 卡池时间窗 → 次数上限 → 支付能力 → 扣费 → 抽 → 落库`。
先扣费后校验会导致"扣了钱但抽不了"，反过来先校验后扣费只是多一次判断。
`expectPayType` 与客户端声明不符时返回 30005，避免"以为用券其实扣了钻"。

### 4. 三重幂等

① 客户端生成 UUIDv7 `requestId`；② 服务端 `SET NX PX` 等价物（`store.idem`）挡住重复提交；
③ 结算在锁内只发生一次。`idem` 里存的 payload 是 **U06 的 `DrawExecuteResult`**，
而 U08 的返回是 `DrawRequestStatus` —— 两者字段不同，U08 必须**逐字段映射**而不是回放，
否则（第一版）会因缺 `state` 字段抛 ZodError。

### 5. 抽卡可 100% 重放

每次抽取落 `seed + algorithmVersion + poolVersion + pitySnapshot` 四要素：
`seed = hashSeed(userId:requestId)`，`pitySnapshot` 存的是**这一批之前**的状态。
后台 B11「一键重放」拿这四项重跑 `rollTen`，逐位比对 `raritySeq`；
后台自测用例断言 `consistent === true`。这是"概率公示可信"的技术依据，
也是出问题后唯一能自证的路径。

### 6. 概率公示的综合概率由同一份代码抽样生成

`simulate()` 用**线上同一个 `rollTen`** 跑大样本，与理论基础概率比对，
偏差门禁 `DEVIATION_GATE = 0.0005`（0.05pp）。发布前必须过这道门禁，
避免"公示写 1.6%、实际 1.2%"这类合规风险。

### 7. 保底是跨抽口径，不是跨批

间隔保底判据是 `pity.sinceLastSrAbove + 1 >= rule.srInterval`，
单抽与十连共用同一计数（存在保底状态里），所以"先单抽 3 次再十连"不会重置进度。

### 8. 后台与用户端状态**刻意分开**

`admin.state.ts` 维护可变的配置态（池/卡/规则/版本/库存/排期/审计），
与用户端 `store` 不共享。后台改配置走"发布"动作生成新版本号，
在线生效的池不可直接改（40004），生效中的规则不可改（40004）——
这防的是"运营手滑改爆线上概率"。

### 9. 任务进度的周期键

`periodKeyOf`：`daily → todayKey()`（东八区 +8 切日）、`growth → 'growth'`。
`(user, task, period)` 唯一 → 跨天自动归零，**不需要定时任务**。
`bumpTask` 用 `Math.min(target, progress + delta)` 夹取且 `completedAt` 只写一次，
所以在 GET 里推进进度是幂等的（这是刻意的：让红点随 GET 自然更新）。

**但"条件型"任务不能只在读口判定**。t5「收集 10 件圣衣」的事实是"拥有多少**种**卡"，
会被抽卡、种子、兑换多条路径改变；若只在 U12 判定，用户抽到 10 种却没打开图鉴页时
进度仍是 0 —— 进度落后于事实。所以判定收敛到 `AssetService.syncCollectionTask()`：
抽卡写路径调一次（及时）、U12 读口调一次（兜底），内部用 `ownedCountOf` 数全量种数，
**不读当前请求的筛选结果**（早期用 `rows.length` 会把筛选态算小，是真缺陷）。

### 9b. 三个 GET 不是纯读（隐性契约，别当 bug 改掉）

以下 GET 会**写任务进度**，这是刻意设计（让红色未领提示随读取动作自然更新，不必额外轮询）：

| 接口 | 写入 | 语义 |
| --- | --- | --- |
| `GET /pools/:code/rates`（U05） | `bumpTask('t3')` | 看过概率公示 |
| `GET /draw/records`（U09） | `bumpTask('t6')` | 看过抽卡记录 |
| `GET /cards/mine`（U12） | `syncCollectionTask()` | 图鉴种数变化的兜底同步点 |

**这是 HTTP 语义的偏离**，必须知情：`GET` 在语义上应是 safe（无副作用），
这里却产生了持久化写入。所以：

- `Cache-Control: public` / CDN 缓存 / Service Worker 预取会让进度在用户不知情时推进。
  当前部署无中间缓存、前端不主动预取，属可接受；**一旦上 CDN 或加预取，这三条必须改语义**
  （把 bump 挪到显式上报，或给写入加 `X-Skip-Task-Bump` 之类的开关）。
- 这三个 bump 全部是 `Math.min` 夹取 + `completedAt` 只写一次，重复读不会多计，
  所以幂等性上安全 —— 不安全的是"**用户意图**"（没看也算看了），不是数据一致性。
- **它们绝不修改钱包与图鉴**：只写 `store.tasks`。发奖只在 U21，`bumpTask` 幂等，
  所以预取的最坏效果是"提前点亮任务"，不会超额、不会重复发放 —— 前端不必为规避副作用
  而放弃预取，但要知道角标会因此变化。
- 前端若缓存了 U20（任务列表），在预取/进入图鉴、记录、公示页后应**失效该缓存**，
  否则红点角标会滞后。QA 的"登录后 `unclaimedCount === 1`"这类新鲜度基线，
  必须在**任何预取之前**读 U20，否则会假红。
- 后台/压测/爬虫扫这三个接口也会推进对应账号的任务进度，压测请用独立账号。

### 10. 演示资产有不变式

`DEMO_WALLET.ticket = 12` 不是随手填的：十连需要 10 券或 1600 钻，
`ticket < 10` 会让演示账号点不动十连。`test/api.spec.ts` 有一条
「演示账号至少有一种支付方式能完成一次十连」把这个不变式钉住。

---

## 五、参考实现：MySQL / Redis Lua / Kafka 路线（**未采用，不参与构建**）

> 这一节描述的是架构方案里的**另一条路线**，当前仓库**没有采用**它。
> 现网实现是 PostgreSQL + 事务 + `pg_advisory_xact_lock` + outbox（见第二、三节）。
> 文件已移到 [`docs/reference/legacy-mysql-lua/`](../../docs/reference/legacy-mysql-lua/README.md)，
> **不再有 npm script 类型检查它们，也不参与构建**。保留是为了记录设计取舍。

业务代码与中间件解耦：默认全内存，切换只改适配器，**用例代码零改动**。

| 参考件 | 文件 | 作用 |
| --- | --- | --- |
| 表结构 | `docs/reference/legacy-mysql-lua/schema.mysql.sql` | MySQL 8.0，20 张表，标 `[全局]` / `[分片 by user_id]` |
| 抽卡脚本 | `docs/reference/legacy-mysql-lua/draw_execute.lua` | Redis 原子抽卡，`{u:<userId>}` hash tag 保证同 slot |
| 落库消费端 | `docs/reference/legacy-mysql-lua/kafka-consumer.ts` | 至少一次投递 + 幂等落库 + 重试/DLT + 抽样对账 |

```bash
# 仅作阅读参考，不要在本地跑（需要真实 MySQL / Kafka 环境，本项目不提供）
# MYSQL_HOST=... KAFKA_BROKERS=... node --import tsx docs/reference/legacy-mysql-lua/kafka-consumer.ts
```

三者的对应关系是刻意对齐的，迁移时按行对照即可：

- `store.idem` ↔ 幂等键 `SET NX PX`（TTL 10min）+ 表 `draw_batch.uk_batch_idem`
- `UserLock` ↔ Lua 单 slot 串行
- `store.pity` ↔ `user_pity_state`（含 `since_last_sr_above`，跨批持久化）
- `store.records` ↔ `draw_record`（`uk_record_batch_seq` 保证批内 seq 唯一）
- `AssetService.deduct` ↔ `user_currency_log.uk_log_idem`（重投不会产生重复流水）
- `infra/metrics.ts` ↔ 生产上换 Prometheus，B15 读同一快照结构

**为什么抽卡不直接写 MySQL**：Redis 决定"这一抽出什么"（一次 Lua ≈ 1 RTT），
MQ 保证"这一抽一定被记下来"。同步写库会让热路径被磁盘 IO 与行锁拖住，
P99 不可控；而"能抽"和"有账"本就是两件事。

**为什么消费端必须自己幂等**：Kafka 只有 at-least-once。`user_card.count`
是自增语义、天然不幂等，所以它只能被"通过批次闸门"的那一次消费执行 ——
`INSERT IGNORE draw_batch` 的 `affectedRows === 0` 就整单回滚。
用 `draw_record` 的 `INSERT IGNORE` 判断是不够的：IGNORE 吞掉冲突后
无法区分"整条已处理"和"处理了一半"。

---

## 六、测试

```bash
pnpm --filter @aichar/api-server test          # 125 用例（PG/Redis 两组在配了 TEST_* 时计入）
pnpm --filter @aichar/api-server typecheck
```

| 文件 | 用例 | 覆盖重点 |
| --- | --- | --- |
| `test/draw.spec.ts` | 22 | 幂等重放、支付优先级、硬保底/间隔保底/大保底、越权 404、三态回查、**同 seed 重放一致性** |
| `test/api.spec.ts` | 46 | 35 条接口逐条 `Schema.parse` + 错误码、任务触发器完整性（t1~t6 走真 HTTP）、演示资产不变式、t5 达成口径 |
| `test/admin.spec.ts` | 33 | 用户 token 打后台 403、在线池/生效规则不可改、乐观锁、**B11 重放 consistent**、看板/实时/审计/RBAC |
| `test/pg.spec.ts` | 5 | 双 Nest 实例打同一 PostgreSQL：并发余额/流水链/保底、同 requestId 只结算一次、审计只追加 |
| `test/ratelimit.spec.ts` | 9 | 令牌桶算法、抽卡/登录 HTTP 429、Redis Lua 多副本共享桶（需 `TEST_REDIS_URL`） |
| `test/jwt.spec.ts` | 9 | `kid` 验签与轮换、生产缺密钥 / 过短密钥 / 内存仓储 fail-fast |

`vitest.config.ts` 用 `pool: 'forks'` + `fileParallelism: false`：
`MemoryStore` 是进程内单例，同进程并行会互相污染；而**文件级并行在这个环境里会假失败**
—— 多个 worker 同时让 Vite 往 `%TEMP%/<mkdtemp>/ssr/<hash>` 写模块缓存，
会被 shell 注入的 fs 代理以 `EPERM` 拒绝，表现为"没有任何断言失败、退出码却是 1、
`Test Files` 从 3 掉到 1~2"。串行后连跑 6 次稳定 3 files / 101 passed。
**判据永远是看 `Test Files` 行：文件数 < 3 就是没跑完，不能当成通过。**

`resetState()` 刻意**不**重置 `METRICS` —— 指标是进程级的，且当前请求要响应
`finish` 后才采样，重置会让 B15 读到 0。

**写断言时的机械判据**（比"事实/快照"这类口头分类好执行）：

> **看这个字段在实现里是从哪儿读出来的。** 从**结算记录**（`store.records` / 批次行 /
> 任务进度行）取 → 必须与首次相等；从 **`walletOf` / `owned` / `item` 现算** →
> 会随期间其它操作变化，不得写强等。

具体到三个接口：

| 接口 | 回放必相等（结算事实） | 现算、不得强等（展示快照） |
| --- | --- | --- |
| U06 抽卡 | `batchId`/`cards`/`pity`/`costAmount` | `currency` |
| U14 分解 | `gains`（本次收益） | `currency`/`newCount` |
| U21 领奖 | `claimedAt`/`rewardAmount` | `currency` |
| U23 兑换 | `orderNo`/`priceDustTotal`/`quantity` | `currency`/`item.count` |

**真正的不变量是"余额增量只发生一次"**，断言要写在那上面 —— 它才是幂等要守的东西，
前两列只是它的表现形式。另外 U21 的幂等锚点是 `claimedAt`（一个任务一个周期只能领一次），
**换 `requestId` 也不会重复发奖**；U23 的锚点是 `userId+requestId`，**换键就是新订单**会再扣。
两者语义不同，别套同一个用例模板。

---

## 七、已知取舍与限制

1. **内存适配器是单进程的**。`MemoryStore` 不跨实例，多副本会各算各的。
   生产必须切 Redis/MySQL（第五节），这不是"待办"而是"必须"。
2. **没有真实 MQ 的集成环境**。Kafka 落地进程未实现，当前只有 `outbox` 表写库。
   `docs/reference/legacy-mysql-lua/` 下的三个文件是**参考实现**，不参与编译，
   也没有在真实 MySQL/Kafka 上跑过链路。
3. **Redis Lua 与 TS 实现必须同步维护**。两者是同一套判定的两份实现
   （xorshift32 + 四档轮盘 + 间隔保底约束），改一处必须改另一处，
   否则"线上抽卡"与"后台重放"会得出不同结果。B11 的重放校验就是为发现这种漂移而存在的。
4. **`ClaimRequestSchema.requestId` 在 `user_task_progress` 无列可落**，
   任务领取的幂等锚点用 `claimedAt`（一个任务一个周期只可能领一次），
   `requestId` 仅做契约校验。要严格"同 requestId 回放"语义需加列，收益低于改动风险，未做。
5. **审计日志是内存环形结构**，重启即丢；生产应写 `audit_log` 表并要求只追加。
6. **已落地**：JWT `kid` 轮换（非 development/test 缺 `JWT_KEYS`/`JWT_SECRET` 启动失败）、Redis 令牌桶限流（429 + 10002）。
   **仍未实现**：后台流水的 ES 检索（当前走内存过滤）、多语言文案、Kafka relay（结算事件已写入 `event_outbox`）。
7. **演示数据与 t5 的口径**：账号初始 `1200 钻 / 12 券`，够一次十连（走券，钻石不动）。
   t5「收集 10 件圣衣」按**图鉴种数 ≥ 10** 判定，同步点有两处：
   - `draw.service` 图鉴入账之后（写路径，用户抽完就应看到进度）；
   - U12 图鉴读口（兜底，覆盖种子/兑换等不经抽卡的变更）。

   **注意别写 flaky 断言**：十连能否一次点亮 t5 取决于**这批抽到多少不重复卡种**，
   不取决于有没有打开图鉴页。实测两次：一次去重 8 种 → 合计 12 种 → t5 完成；
   另一次去重 4 种（含与种子重叠）→ 合计 8 种 → t5 仍 0/1，属**正确行为**（确实没收集满）。
   QA 若要走通，先补满图鉴或断言"owned ≥ 10 ⇒ t5 completed"。
   门槛与口径由 `test/api.spec.ts` 的「t5 收集任务的达成口径」用确定性注入钉住
   （9 种不达成、筛选态不会把种数算小、第 10 种达成后 `progress` 停在 1 不累加）。
