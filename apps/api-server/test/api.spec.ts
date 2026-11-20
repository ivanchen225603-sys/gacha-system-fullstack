/**
 * 全量接口契约测试（35 条用户端接口 + 鉴权）。
 *
 * 目的：证明"每个接口都存在、都过统一包络、出参都能被 schema 接受"。
 * 这是本项目唯一的**机器化契约门禁** —— 前端三端都靠 `@aichar/shared/schema`
 * 的类型，服务端只要有一条不合契约，就等于三端同时炸。
 *
 * 覆盖策略：GET 类逐个断言 `code=0` + `Schema.parse` 通过；写接口单独造数据。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  AnnouncementDetailSchema,
  AnnouncementListSchema,
  BootstrapSchema,
  CardDetailSchema,
  ComplianceStatusSchema,
  CouponListSchema,
  DrawStatsSchema,
  ERROR_CODE,
  FaqListSchema,
  ItemListSchema,
  LedgerListSchema,
  LoginResultSchema,
  MarkReadResultSchema,
  MyCardListSchema,
  PityListSchema,
  PoolDetailSchema,
  PoolListSchema,
  PoolRatesSchema,
  RealnameResultSchema,
  RefreshResultSchema,
  ShareCardSchema,
  ShopListSchema,
  TaskListSchema,
  UserProfileSchema,
  UpdateSettingsResultSchema,
  WalletSchema,
  cursorPage,
  PoolCardItemSchema,
  DrawRecordItemSchema,
  ConvertResultSchema,
  ClaimResultSchema,
  RedeemResultSchema,
} from '@aichar/shared/schema'
import { POOLS } from '@aichar/game-config'
import { currentPoolVersion, createTestApp, expectEnvelope, resetState, type TestContext } from './harness.js'
import { DEMO_PHONE, DEMO_USER_ID, DEMO_WALLET } from '../src/infra/seed.js'

let ctx: TestContext
let token: string

beforeAll(async () => {
  ctx = await createTestApp()
  token = await ctx.token()
})

afterAll(async () => {
  await ctx.app.close()
})

beforeEach(() => {
  resetState(ctx)
})

function authed(path: string): ReturnType<TestContext['http']>['get'] extends never ? never : any {
  return ctx.http().get(path).set('Authorization', `Bearer ${token}`)
}

/** 断言：包络合法 + code=0 + data 能过指定 schema */
async function expectOk<T extends z.ZodTypeAny>(
  request: { then: unknown } & PromiseLike<{ body: unknown }>,
  schema: T,
): Promise<z.infer<T>> {
  const res = await (request as Promise<{ body: unknown }>)
  const envelope = expectEnvelope(res.body)
  expect(envelope.code, `接口返回错误：${envelope.message}`).toBe(ERROR_CODE.OK)
  return schema.parse(envelope.data) as z.infer<T>
}

describe('鉴权 A01~A03', () => {
  it('A01 短信登录返回双 token 与完整 profile', async () => {
    const res = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ type: 'sms', phone: DEMO_PHONE, code: '123456' })
    // POST 也必须回 200：本项目把"传输成功"与"业务成功"分开表达，
    // 三端封装层只认 200 + body.code，看到 201 会被当成异常分支
    expect(res.status).toBe(200)
    const result = LoginResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.accessToken).toBeTruthy()
    expect(result.refreshToken).toBeTruthy()
    expect(result.expiresIn).toBeGreaterThan(0)
    expect(result.isNewUser).toBe(false)
    expect(result.profile.uid).toBe('10001')
    expect(result.profile.phoneMasked).toMatch(/^\d{3}\*{4}\d{4}$/)
  })

  it('A01 手机号缺失 → 10001', async () => {
    const res = await ctx.http().post('/api/v1/auth/login').send({ type: 'sms', code: '1' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.PARAM_INVALID)
  })

  it('A02 refresh 换新的 access token', async () => {
    const login = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ type: 'sms', phone: DEMO_PHONE, code: '123456' })
    const { refreshToken } = LoginResultSchema.parse(expectEnvelope(login.body).data)

    const res = await ctx.http().post('/api/v1/auth/refresh').send({ refreshToken })
    const result = RefreshResultSchema.parse(expectEnvelope(res.body).data)
    expect(result.accessToken).toBeTruthy()
    expect(result.expiresIn).toBeGreaterThan(0)
  })

  it('A02 拿 access token 当 refresh 用 → 20001（typ 校验生效）', async () => {
    const res = await ctx.http().post('/api/v1/auth/refresh').send({ refreshToken: token })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.UNAUTHORIZED)
  })

  it('未登录访问需鉴权接口 → HTTP 401', async () => {
    const res = await ctx.http().get('/api/v1/user/wallet')
    expect(res.status).toBe(401)
  })

  it('A03 登出后原 token 进黑名单 → 401', async () => {
    const login = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ type: 'sms', phone: DEMO_PHONE, code: '123456' })
    const { accessToken } = LoginResultSchema.parse(expectEnvelope(login.body).data)

    const out = await ctx
      .http()
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({})
    expect(expectEnvelope(out.body).code).toBe(ERROR_CODE.OK)

    const after = await ctx
      .http()
      .get('/api/v1/user/wallet')
      .set('Authorization', `Bearer ${accessToken}`)
    expect(after.status).toBe(401)
  })
})

describe('卡池与公示 U01~U05', () => {
  it('U01 bootstrap 聚合首屏数据（匿名可访问）', async () => {
    const data = await expectOk(ctx.http().get('/api/v1/app/bootstrap'), BootstrapSchema)
    expect(data.themes.length).toBeGreaterThanOrEqual(7)
    expect(data.defaultTheme).toBeTruthy()
    expect(data.compliance.warnThresholds.length).toBeGreaterThan(0)
  })

  it('U02 卡池列表按 on/upcoming/ended/closed 四组返回', async () => {
    const data = await expectOk(ctx.http().get('/api/v1/pools'), PoolListSchema)
    const total = data.on.length + data.upcoming.length + data.ended.length + data.closed.length
    expect(total).toBeGreaterThan(0)
    expect(data.on.length).toBeGreaterThan(0)
    // 每个池的 UP 预览由服务端 join 好，前端不自己查
    expect(data.on[0]!.upPreview.length).toBeGreaterThan(0)
  })

  it('U03 卡池详情含保底进度与排期', async () => {
    const data = await expectOk(ctx.http().get('/api/v1/pools/pool_perm'), PoolDetailSchema)
    expect(data.pool.code).toBe('pool_perm')
    expect(data.pityProgress.hardAt).toBe(90)
    expect(data.pityProgress.srInterval).toBe(10)
    expect(data.schedule.timezone).toBeTruthy()
  })

  it('U04 卡池内容一览（含 N 档卡，未获得为剪影）', async () => {
    const data = await expectOk(
      ctx.http().get('/api/v1/pools/pool_perm/cards?size=100'),
      cursorPage(PoolCardItemSchema),
    )
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.list.some((card) => card.rarity === 2)).toBe(true)
  })

  it('U05 概率公示：综合概率与规则表一致，含仿真基线', async () => {
    const data = await expectOk(ctx.http().get('/api/v1/pools/pool_star/rates'), PoolRatesSchema)
    expect(data.ruleVersion).toBeTruthy()
    expect(data.rarityRates).toHaveLength(4)
    const ssr = data.rarityRates.find((row) => row.rarity === 5)!
    expect(ssr.baseRate).toBeCloseTo(0.006, 6)
    expect(ssr.comprehensiveRate).toBeGreaterThan(ssr.baseRate)
    expect(data.simulated.sampleSize).toBeGreaterThan(0)
  })

  it('U03/U04/U05 卡池不存在 → 10003', async () => {
    for (const path of ['/api/v1/pools/nope', '/api/v1/pools/nope/cards', '/api/v1/pools/nope/rates']) {
      const res = await ctx.http().get(path)
      expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.NOT_FOUND)
    }
  })
})

describe('抽卡 U06~U08', () => {
  it('U06/U07/U08 三件套串起来可用', async () => {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.diamond = 100_000
    wallet.freeToday = 0

    const execute = await ctx
      .http()
      .post('/api/v1/draw/execute')
      .set('Authorization', `Bearer ${token}`)
      .send({ expectedPoolVersion: await currentPoolVersion(ctx, 'pool_perm'), poolId: 'pool_perm', times: 10, requestId: 'api-suite-draw-01' })
    const envelope = expectEnvelope(execute.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    const { batchId } = envelope.data as { batchId: string }

    const batch = await expectOk(
      authed(`/api/v1/draw/batches/${batchId}`),
      z.object({ batchId: z.string(), cards: z.array(z.any()) }),
    )
    expect(batch.cards).toHaveLength(10)

    const status = await expectOk(
      authed('/api/v1/draw/requests/api-suite-draw-01'),
      z.object({ state: z.literal('DONE') }),
    )
    expect(status.state).toBe('DONE')
  })
})

describe('记录与统计 U09~U11', () => {
  beforeEach(async () => {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.diamond = 100_000
    wallet.freeToday = 0
    await ctx
      .http()
      .post('/api/v1/draw/execute')
      .set('Authorization', `Bearer ${token}`)
      .send({ expectedPoolVersion: await currentPoolVersion(ctx, 'pool_perm'), poolId: 'pool_perm', times: 10, requestId: 'api-suite-recs-01' })
  })

  it('U09 记录列表（游标分页，只看自己的）', async () => {
    const data = await expectOk(authed('/api/v1/draw/records?size=5'), cursorPage(DrawRecordItemSchema))
    expect(data.list).toHaveLength(5)
    expect(data.hasMore).toBe(true)
    expect(data.nextCursor).toBeTruthy()
  })

  it('U10 记录详情含 seed 与保底快照（可重放四要素）', async () => {
    const list = await expectOk(authed('/api/v1/draw/records?size=1'), cursorPage(DrawRecordItemSchema))
    const recordId = list.list[0]!.recordId
    const data = await expectOk(
      authed(`/api/v1/draw/records/${recordId}`),
      z.object({
        seed: z.number(),
        algorithmVersion: z.string(),
        poolVersion: z.number(),
        pitySnapshot: z.object({
          pityGroup: z.string(),
          sinceLastSsr: z.number(),
          sinceLastSrAbove: z.number(),
          upMissCount: z.number(),
          usedCount: z.number(),
        }),
      }),
    )
    expect(data.seed).toBeGreaterThan(0)
    expect(data.algorithmVersion).toBeTruthy()
  })

  it('U11 统计：总数与稀有度分布自洽', async () => {
    const data = await expectOk(authed('/api/v1/draw/stats'), DrawStatsSchema)
    expect(data.totalDraws).toBe(10)
    // ★ 四档稀有度（N/R/SR/SSR）必须能加总回总数，否则统计页会出现"总数 10、分布合计 7"
    const sum = data.byRarity.r2 + data.byRarity.r3 + data.byRarity.r4 + data.byRarity.r5
    expect(sum).toBe(data.totalDraws)
    expect(data.collectRate.total).toBeGreaterThan(0)
  })
})

describe('收集与转化 U12~U15', () => {
  it('U12 图鉴：含 summary 与新增标记', async () => {
    const data = await expectOk(authed('/api/v1/cards/mine?size=50'), MyCardListSchema)
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.summary.owned).toBe(data.list.length)
    expect(data.summary.total).toBeGreaterThanOrEqual(data.summary.owned)
    expect(data.list.every((card) => typeof card.thumbUrl === 'string' && typeof card.imageUrl === 'string')).toBe(true)
    // 卡面素材已下线：本项目不绑第三方 IP，前端统一走 CardPlaceholder 的几何占位。
    // 契约仍必须**下发这两个字段**（哪怕是空串），否则前端拿不到降级信号会渲染出错。
    // 原先这里断言"至少一张卡带非空 URL"，那是素材还在时的口径，已随素材一起删除。
    expect(Object.keys(data.list[0]).includes('thumbUrl')).toBe(true)
    expect(Object.keys(data.list[0]).includes('imageUrl')).toBe(true)
  })

  it('U12 summary 与筛选解耦：筛选只影响列表，不影响收集率', async () => {
    // 前端图鉴页用 `total - owned` 画未获得剪影，`owned` 若跟着筛选走，
    // 筛 SSR 时会从 4 掉到 1 → 剪影暴涨。摘要必须是全量口径。
    const all = await expectOk(authed('/api/v1/cards/mine?size=50'), MyCardListSchema)
    const filtered = await expectOk(authed('/api/v1/cards/mine?size=50&rarity=5'), MyCardListSchema)

    expect(filtered.list.length).toBeLessThan(all.list.length)
    expect(filtered.summary).toEqual(all.summary)
    // 每个稀有度的分布也必须来自全量，否则筛选后其它档位会显示 0
    expect(all.summary.byRarity.r5 + all.summary.byRarity.r4
      + all.summary.byRarity.r3 + all.summary.byRarity.r2).toBe(all.summary.owned)
  })

  it('U13 卡牌详情：拥有态给出转化预览', async () => {
    const data = await expectOk(authed('/api/v1/cards/c5_01'), CardDetailSchema)
    expect(data.owned).toBe(true)
    expect(data.count).toBe(3)
    expect(data.convertPreview.convertibleCount).toBe(2)
    expect(data.convertPreview.disabledReason).toBeNull()
  })

  it('U13 未拥有的卡：转化按钮置灰且有原因', async () => {
    const data = await expectOk(authed('/api/v1/cards/c5_16'), CardDetailSchema)
    expect(data.owned).toBe(false)
    expect(data.convertPreview.disabledReason).toBeTruthy()
  })

  it('U14 转化：扣 1 张、加钻石与星尘、参数非法时报错', async () => {
    const before = ctx.store().wallets.get(DEMO_USER_ID)!
    const diamondBefore = before.diamond
    const dustBefore = before.dust

    const data = await expectOk(
      ctx
        .http()
        .post('/api/v1/cards/convert')
        .set('Authorization', `Bearer ${token}`)
        .send({ cardId: 'c5_01', count: 1, requestId: 'api-suite-convert-01' }),
      ConvertResultSchema,
    )
    expect(data.newCount).toBe(2)
    expect(data.currency.diamond).toBe(diamondBefore + data.diamondGain)
    expect(data.currency.dust).toBe(dustBefore + data.dustGain)

    // 不能把唯一一张转掉
    const tooMany = await ctx
      .http()
      .post('/api/v1/cards/convert')
      .set('Authorization', `Bearer ${token}`)
      .send({ cardId: 'c2_01', count: 1, requestId: 'api-suite-convert-02' })
    expect(expectEnvelope(tooMany.body).code).toBe(ERROR_CODE.CARD_COUNT_NOT_ENOUGH)
  })

  it('U15 清除新卡标记', async () => {
    const data = await expectOk(
      ctx
        .http()
        .post('/api/v1/cards/mark-read')
        .set('Authorization', `Bearer ${token}`)
        .send({ cardIds: ['c5_01'] }),
      MarkReadResultSchema,
    )
    expect(data.cleared).toBe(1)
    expect(ctx.store().owned.get(`${DEMO_USER_ID}:c5_01`)!.isNew).toBe(false)
  })
})

describe('资源域 U16~U19', () => {
  it('U16 钱包含抽卡统计与今日消耗', async () => {
    const data = await expectOk(authed('/api/v1/user/wallet'), WalletSchema)
    // 引用种子常量而不是字面量：断言的语义是"接口返回 == 播种值"，
    // 不是"播种值必须是 1200"。写死会让每次调演示资产都假红。
    expect(data.diamond).toBe(DEMO_WALLET.diamond)
    expect(data.freeDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('U17 货币流水（游标分页 + 服务端翻译）', async () => {
    const data = await expectOk(authed('/api/v1/user/currency/ledger?size=10'), LedgerListSchema)
    expect(Array.isArray(data.list)).toBe(true)
  })

  it('U18 券包：全部为有效券类型，过期券被标记', async () => {
    const data = await expectOk(authed('/api/v1/user/coupons'), CouponListSchema)
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.list.every((coupon) => coupon.type === 1)).toBe(true)
    expect(data.list.some((coupon) => coupon.status === 'expired')).toBe(true)
    expect(data.totalValid).toBe(data.list.filter((row) => row.status === 'valid').length)
  })

  it('U19 背包：道具类型与名称语义一致', async () => {
    const data = await expectOk(authed('/api/v1/items/mine'), ItemListSchema)
    expect(data.list.length).toBe(3)
    const badge = data.list.find((item) => item.itemRefId === 'badge_bronze')!
    expect(badge.itemType).toBe(2)
    expect(badge.itemTypeName).toBe('徽章')
    const frame = data.list.find((item) => item.itemRefId === 'frame_gold')!
    expect(frame.itemType).toBe(4)
    expect(frame.itemTypeName).toBe('头像框')
  })
})

describe('任务与商店 U20~U23', () => {
  it('U20 任务列表含每日重置时间与未领取计数', async () => {
    const data = await expectOk(authed('/api/v1/tasks'), TaskListSchema)
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.dailyResetAt).toBeGreaterThan(Date.now() - 1000)
    // 不硬编码 0：未领取数必须等于列表自洽推导值。
    // 硬编码 0 会随"补全任务触发器"而假红（t1 登录即完成），红得毫无意义。
    expect(data.unclaimedCount).toBe(
      data.list.filter((task) => task.completed && !task.claimed).length,
    )
  })

  it('U21 未完成的任务不能领取 → 30012', async () => {
    const res = await ctx
      .http()
      .post('/api/v1/tasks/t1/claim')
      .set('Authorization', `Bearer ${token}`)
      .send({ requestId: 'api-suite-claim-00' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.TASK_NOT_COMPLETED)
  })

  it('U21 完成后可领取，重复领取幂等不重复发放', async () => {
    // 直接把进度推满（等价于玩家完成了任务）
    // 注意：不按 `user:task:date` 拼 key —— periodKey 的口径由 AssetService 决定，
    // 测试自己重算会因时区（UTC vs 本地）与周期类型漂移而取不到行。按 taskId 找行才稳。
    const progress = [...ctx.store().tasks.values()].find((item) => item.taskId === 't1')!
    progress.progress = 1
    progress.completedAt = Date.now()

    const first = await expectOk(
      ctx
        .http()
        .post('/api/v1/tasks/t1/claim')
        .set('Authorization', `Bearer ${token}`)
        .send({ requestId: 'api-suite-claim-01' }),
      ClaimResultSchema,
    )
    const balanceAfterFirst = { ...first.currency }

    const second = await expectOk(
      ctx
        .http()
        .post('/api/v1/tasks/t1/claim')
        .set('Authorization', `Bearer ${token}`)
        .send({ requestId: 'api-suite-claim-02' }),
      ClaimResultSchema,
    )
    expect(second.rewardAmount).toBe(first.rewardAmount)
    expect(second.currency).toEqual(balanceAfterFirst)
  })

  it('U22 商店列表：售罄/未开放商品 enabled=false', async () => {
    const data = await expectOk(authed('/api/v1/shop/items'), ShopListSchema)
    expect(data.list.length).toBe(5)
    const unavailable = data.list.find((item) => item.itemId === 's4')!
    expect(unavailable.enabled).toBe(false)
  })

  it('U23 兑换：扣星尘、进背包或钱包，重复 requestId 幂等', async () => {
    const before = ctx.store().wallets.get(DEMO_USER_ID)!.dust
    const payload = { itemId: 's1', quantity: 2, requestId: 'api-suite-redeem-01' }

    const first = await expectOk(
      ctx.http().post('/api/v1/shop/redeem').set('Authorization', `Bearer ${token}`).send(payload),
      RedeemResultSchema,
    )
    expect(first.priceDustTotal).toBe(40)
    expect(first.currency.dust).toBe(before - 40)

    const second = await expectOk(
      ctx.http().post('/api/v1/shop/redeem').set('Authorization', `Bearer ${token}`).send(payload),
      RedeemResultSchema,
    )
    expect(second.orderNo).toBe(first.orderNo)
    expect(second.currency.dust).toBe(first.currency.dust)
  })

  it('U23 未开放商品 → 30014；星尘不足 → 30013', async () => {
    const unavailable = await ctx
      .http()
      .post('/api/v1/shop/redeem')
      .set('Authorization', `Bearer ${token}`)
      .send({ itemId: 's4', quantity: 1, requestId: 'api-suite-redeem-02' })
    expect(expectEnvelope(unavailable.body).code).toBe(ERROR_CODE.SHOP_ITEM_UNAVAILABLE)

    ctx.store().wallets.get(DEMO_USER_ID)!.dust = 0
    const poor = await ctx
      .http()
      .post('/api/v1/shop/redeem')
      .set('Authorization', `Bearer ${token}`)
      .send({ itemId: 's1', quantity: 1, requestId: 'api-suite-redeem-03' })
    expect(expectEnvelope(poor.body).code).toBe(ERROR_CODE.DUST_NOT_ENOUGH)
  })
})

describe('运营内容与合规 U24~U26', () => {
  it('U24 公告列表：置顶在前，未登录 isRead 全 false', async () => {
    const data = await expectOk(ctx.http().get('/api/v1/announcements?size=10'), AnnouncementListSchema)
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.list.every((item) => item.isRead === false)).toBe(true)
    expect(data.unreadCount).toBeGreaterThan(0)
  })

  it('U25 公告详情返回结构化 block（不是裸 HTML）', async () => {
    const list = await expectOk(ctx.http().get('/api/v1/announcements?size=1'), AnnouncementListSchema)
    const id = list.list[0]!.id
    const data = await expectOk(ctx.http().get(`/api/v1/announcements/${id}`), AnnouncementDetailSchema)
    expect(data.body.length).toBeGreaterThan(0)
    for (const block of data.body) {
      expect(['p', 'h', 'ul', 'kv']).toContain(block.type)
    }
  })

  it('U25 公告不存在 → 10003', async () => {
    const res = await ctx.http().get('/api/v1/announcements/nope')
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.NOT_FOUND)
  })

  it('U26 FAQ 按 order 升序', async () => {
    const data = await expectOk(ctx.http().get('/api/v1/faq'), FaqListSchema)
    expect(data.list.length).toBeGreaterThan(0)
    const orders = data.list.map((item) => item.order)
    expect([...orders].sort((a, b) => a - b)).toEqual(orders)
    expect(data.customerService.entry).toBeTruthy()
  })
})

describe('合规 U27~U28', () => {
  it('U27 合规状态含阈值与会话计数', async () => {
    const data = await expectOk(authed('/api/v1/compliance/status'), ComplianceStatusSchema)
    expect(data.warnThresholds.length).toBeGreaterThan(0)
    expect(data.warnLevel).toBe(0)
    expect(data.rules.length).toBeGreaterThan(0)
    expect(data.realnameStatus).toBe('none')
  })

  it('U28 实名：存掩码不存明文，能判未成年', async () => {
    const data = await expectOk(
      ctx
        .http()
        .post('/api/v1/compliance/realname')
        .set('Authorization', `Bearer ${token}`)
        .send({ realName: '张三丰', idCardNo: '110101201001011234', requestId: 'api-suite-realname-01' }),
      RealnameResultSchema,
    )
    expect(data.status).toBe('verified')
    expect(data.isMinor).toBe(true)
    expect(data.maskedIdCard).not.toContain('201001011234')

    // 明文绝不能落库
    const user = ctx.store().users.get(DEMO_USER_ID)!
    expect(JSON.stringify(user)).not.toContain('110101201001011234')
    expect(user.realnameHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('U28 身份证号非法 → 10001', async () => {
    const res = await ctx
      .http()
      .post('/api/v1/compliance/realname')
      .set('Authorization', `Bearer ${token}`)
      .send({ realName: '张三丰', idCardNo: '123', requestId: 'api-suite-realname-02' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.PARAM_INVALID)
  })
})

describe('用户域 U29~U32', () => {
  it('U29 分享卡：已拥有可分享，未拥有拒绝', async () => {
    const data = await expectOk(authed('/api/v1/share/card?cardId=c5_01'), ShareCardSchema)
    expect(data.sharePath).toContain('c5_01')
    expect(data.title).toBeTruthy()

    const denied = await ctx
      .http()
      .get('/api/v1/share/card?cardId=c5_16')
      .set('Authorization', `Bearer ${token}`)
    expect(expectEnvelope(denied.body).code).toBe(ERROR_CODE.NO_PERMISSION)
  })

  it('U30 个人资料：手机号脱敏、含设置与货币', async () => {
    const data = await expectOk(authed('/api/v1/user/profile'), UserProfileSchema)
    expect(data.phoneMasked).toBe('138****8888')
    expect(data.settings.theme).toBe('goldcloth')
    expect(data.currency.diamond).toBe(DEMO_WALLET.diamond)
  })

  it('U31 设置更新：部分字段覆盖，非法主题拒绝', async () => {
    const data = await expectOk(
      ctx
        .http()
        .put('/api/v1/user/settings')
        .set('Authorization', `Bearer ${token}`)
        .send({ theme: 'sakura' }),
      UpdateSettingsResultSchema,
    )
    expect(data.settings.theme).toBe('sakura')
    // 其它字段不被覆盖
    expect(data.settings.vibration).toBe(true)

    const bad = await ctx
      .http()
      .put('/api/v1/user/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ theme: 'not-a-theme' })
    expect(expectEnvelope(bad.body).code).toBe(ERROR_CODE.PARAM_INVALID)

    const empty = await ctx
      .http()
      .put('/api/v1/user/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({})
    expect(expectEnvelope(empty.body).code).toBe(ERROR_CODE.PARAM_INVALID)
  })

  it('U32 保底进度：覆盖全部卡池', async () => {
    const data = await expectOk(authed('/api/v1/user/pity'), PityListSchema)
    expect(data.list.length).toBeGreaterThanOrEqual(5)
    expect(data.list[0]!.hardAt).toBe(90)
    expect(data.list[0]!.srInterval).toBe(10)
  })
})

describe('任务触发器完整性（t1~t6 必须都能被真实行为推动）', () => {
  // ★ 禁止把下面的 ctx.http() 换成直接写 store（ctx.store().tasks.get(...).progress = 1）。
  //   本条用例的全部价值来自"走真 HTTP 触发接线"：它同时验证池/记录/图鉴/资源四个域
  //   的 bumpTask 调用点都接上了。换成写 store 后断言照样会绿，但接线不再被验证 ——
  //   而本仓没有 git，这种静默退化不会留下任何痕迹。
  it('六个任务各有一条可达触发器，全部能完成', async () => {
    // 走真实接口驱动，不直接改 store（改 store 只能证明"计数能加"，不能证明"接上了线"）
    const freshLogin = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ type: 'sms', phone: DEMO_PHONE, code: '123456' })
    const freshToken = LoginResultSchema.parse(expectEnvelope(freshLogin.body).data).accessToken
    const auth = { Authorization: `Bearer ${freshToken}` }

    // t1：登录即完成（上面这次登录已触发）

    // t2（免费单抽）+ t4（十连）：种子钱包 freeToday=1、diamond 需补足
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.diamond = 100_000
    await ctx.http().post('/api/v1/draw/execute').set(auth).send({ expectedPoolVersion: await currentPoolVersion(ctx, 'pool_perm'), poolId: 'pool_perm', times: 1, requestId: 'trigger-t2' })
    await ctx.http().post('/api/v1/draw/execute').set(auth).send({ expectedPoolVersion: await currentPoolVersion(ctx, 'pool_perm'), poolId: 'pool_perm', times: 10, requestId: 'trigger-t4' })

    // t3：看概率公示
    await ctx.http().get('/api/v1/pools/pool_perm/rates').set(auth)

    // t5：图鉴满 10 种。种子只有 4 种，这里直接补 6 种已有卡牌，
    // 因为"抽到哪 6 张"是随机的，用抽卡凑 10 种会让用例变成概率测试。
    for (const cardId of ['c5_02', 'c5_03', 'c4_02', 'c4_03', 'c3_02', 'c3_03']) {
      ctx.store().owned.set(`${DEMO_USER_ID}:${cardId}`, {
        userId: DEMO_USER_ID,
        cardId,
        count: 1,
        isNew: false,
        firstObtainedAt: Date.now(),
        lastObtainedAt: Date.now(),
      })
    }
    await ctx.http().get('/api/v1/cards/mine?size=100').set(auth)

    // t6：看抽卡记录
    await ctx.http().get('/api/v1/draw/records?size=10').set(auth)

    const tasks = await expectOk(
      ctx.http().get('/api/v1/tasks').set(auth),
      TaskListSchema,
    )

    const missing = tasks.list.filter((task) => !task.completed).map((task) => task.taskId)
    expect(missing, `以下任务没有任何可达触发器：${missing.join(', ')}`).toEqual([])
    expect(tasks.unclaimedCount).toBe(tasks.list.length)
  })
})

describe('演示数据可用性（防"演示账号点不动十连"回归）', () => {
  /**
   * 这条不是接口测试，而是**演示数据的不变式**。
   *
   * 背景：演示账号曾配置为 1200 钻 / 3 券，十连需要 1600 钻或 10 券 → 前端联调点十连
   * 直接撞 30004，且任务 t4「完成一次十连」在演示环境永远完不成。当时是靠人工发现
   * 的，说明缺少一条把"演示资产必须够抽"钉下来的断言。
   */
  it('演示账号至少有一种支付方式能完成一次十连', () => {
    const pool = POOLS.find((item) => item.id === 'pool_perm')
    expect(pool, 'pool_perm 必须存在，它是演示主卡池').toBeTruthy()
    const tenPullDiamond = pool!.costSingle * 10
    // 支付优先级 免费 > 券 > 钻；十连不吃免费次数，所以只需券或钻任一达标
    const byTicket = DEMO_WALLET.ticket >= 10
    const byDiamond = DEMO_WALLET.diamond >= tenPullDiamond
    expect(
      byTicket || byDiamond,
      `演示账号付不起十连：券 ${DEMO_WALLET.ticket}（需 10），钻 ${DEMO_WALLET.diamond}（需 ${tenPullDiamond}）`,
    ).toBe(true)
  })
})

/**
 * t5「收集 10 件圣衣」的**门槛与口径**。
 *
 * 这条用例存在的原因：t5 曾经只在 U12 的读口用 `rows.length` 判定，
 * 而 rows 是**筛选后**的结果 —— 用户筛 `rarity=2` 时 12 种卡只剩 4 行，
 * 进度就会被算小（真实缺陷，已修为 `AssetService.ownedCountOf` 全量种数）。
 * 同时"十连后 t5 是否立刻完成"取决于抽到多少**不重复**卡种，
 * 属随机量，所以这里用直接注入图鉴的方式做**确定性**验证，
 * 避免 QA 在演示环境写出 flaky 断言。
 */
describe('t5 收集任务的达成口径', () => {
  const extra = (ids: string[]) => {
    for (const cardId of ids) {
      ctx.store().owned.set(`${DEMO_USER_ID}:${cardId}`, {
        userId: DEMO_USER_ID,
        cardId,
        count: 1,
        isNew: false,
        firstObtainedAt: Date.now(),
        lastObtainedAt: Date.now(),
      })
    }
  }

  const t5Of = async () => {
    const list = await expectOk(
      ctx.http().get('/api/v1/tasks').set('Authorization', `Bearer ${token}`),
      TaskListSchema,
    )
    return list.list.find((task) => task.taskId === 't5')!
  }

  it('9 种卡不达成；筛选态也不会把种数算小', async () => {
    // 种子已有 4 种，补 5 种 → 恰好 9 种，差 1
    extra(['c5_02', 'c5_03', 'c5_04', 'c4_02', 'c4_03'])
    // 带筛选的请求在旧实现里会把 rows 砍到 4 行；新实现按全量种数判定
    await expectOk(
      ctx.http().get('/api/v1/cards/mine?size=100&rarity=2').set('Authorization', `Bearer ${token}`),
      MyCardListSchema,
    )
    expect((await t5Of()).completed).toBe(false)
  })

  it('第 10 种达成后立即完成，且重复触发不多计', async () => {
    // beforeEach 会重置 store，所以这里必须自己补满到 10 种（种子 4 + 6）
    extra(['c5_02', 'c5_03', 'c5_04', 'c4_02', 'c4_03', 'c4_04'])
    await expectOk(
      ctx.http().get('/api/v1/cards/mine?size=100').set('Authorization', `Bearer ${token}`),
      MyCardListSchema,
    )
    const first = await t5Of()
    expect(first.completed).toBe(true)
    expect(first.progress).toBe(1)

    // 再访读口 3 次：progress 停在 1（targetValue=1），不会刷成 2
    for (let i = 0; i < 3; i++) {
      await ctx.http().get('/api/v1/cards/mine?size=100').set('Authorization', `Bearer ${token}`)
    }
    expect((await t5Of()).progress).toBe(1)
  })
})
