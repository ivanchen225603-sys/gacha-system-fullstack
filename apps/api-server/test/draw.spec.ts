/**
 * 抽卡核心链路集成测试（U06 / U07 / U08）。
 *
 * 这些用例**不是**为了刷覆盖率，每一个都对应一条会导致资损或客诉的语义：
 *  - 幂等失效 → 重复扣费；
 *  - 扣费顺序错 → "钱扣了但抽不了"；
 *  - 间隔保底口径错 → 公示的"每 10 抽必出 SR"变成虚假宣传；
 *  - 保底快照缺失 → 后台重放校验永久不一致（可审计性破产）。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createRng, hashSeed, rollTen } from '@aichar/shared/domain'
import { ERROR_CODE, DrawExecuteResultSchema, DrawRequestStatusSchema } from '@aichar/shared/schema'
import { currentPoolVersion, createTestApp, expectEnvelope, resetState, type TestContext } from './harness.js'
import { DEMO_USER_ID } from '../src/infra/seed.js'
import { POOL_CONFIGS, RULE } from '../src/infra/rule.js'

/** 常驻池：`startAt` 已过、`endAt` 为 null，任何时间都可抽 */
const POOL = 'pool_perm'
/** 限定池：有 UP 5 星，用于验证大保底 */
const POOL_UP = 'pool_star'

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

/** 给演示号充足钻石，避免用例被"钻石不足"挡住 */
function fundWallet(diamond = 100_000, ticket = 0): void {
  const wallet = ctx.store().wallets.get(DEMO_USER_ID)
  if (!wallet) throw new Error('演示账号钱包未初始化')
  wallet.diamond = diamond
  wallet.ticket = ticket
  wallet.freeToday = 0
}

async function draw(body: Record<string, unknown>) {
  return ctx
    .http()
    .post('/api/v1/draw/execute')
    .set('Authorization', `Bearer ${token}`)
    .send({ expectedPoolVersion: await currentPoolVersion(ctx, String(body.poolId)), ...body })
}

describe('U06 抽卡执行', () => {
  it('单抽：扣钻石、返回 1 张卡、保底推进、图鉴与记录各 +1', async () => {
    fundWallet(100_000)
    const before = ctx.store()
    const diamondBefore = before.wallets.get(DEMO_USER_ID)!.diamond
    const ownedBefore = [...before.owned.values()].reduce((sum, row) => sum + row.count, 0)

    const res = await draw({ poolId: POOL, times: 1, requestId: 'req-single-0001' })
    const envelope = expectEnvelope(res.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)

    const result = DrawExecuteResultSchema.parse(envelope.data)
    expect(result.times).toBe(1)
    expect(result.cards).toHaveLength(1)
    expect(result.payType).toBe(3)
    expect(result.costAmount).toBe(160)
    expect(result.currency.diamond).toBe(diamondBefore - 160)
    expect(result.queued).toBe(false)

    const store = ctx.store()
    expect(store.batches).toHaveLength(1)
    expect(store.records).toHaveLength(1)
    expect(store.records[0]!.batchId).toBe(result.batchId)
    expect(store.ledger.some((row) => row.bizType === 'draw' && row.changeAmount === -160)).toBe(true)

    const ownedAfter = [...store.owned.values()].reduce((sum, row) => sum + row.count, 0)
    expect(ownedAfter).toBe(ownedBefore + 1)

    // 保底计数必须真的前进（不是"返回了算好的 pity 但没落库"）
    const pity = store.pity.get(`${DEMO_USER_ID}:permanent`)
    expect(pity?.totalDrawCount).toBe(1)
  })

  it('幂等：同一 requestId 重复提交返回首次结果，钱包不再扣第二次', async () => {
    fundWallet(100_000)
    const first = await draw({ poolId: POOL, times: 1, requestId: 'req-idem-0001' })
    const firstResult = DrawExecuteResultSchema.parse(expectEnvelope(first.body).data)

    const diamondAfterFirst = ctx.store().wallets.get(DEMO_USER_ID)!.diamond

    const second = await draw({ poolId: POOL, times: 1, requestId: 'req-idem-0001' })
    const secondEnvelope = expectEnvelope(second.body)
    expect(secondEnvelope.code).toBe(ERROR_CODE.OK)
    const secondResult = DrawExecuteResultSchema.parse(secondEnvelope.data)

    expect(secondResult.batchId).toBe(firstResult.batchId)
    expect(secondResult.cards).toEqual(firstResult.cards)
    expect(ctx.store().wallets.get(DEMO_USER_ID)!.diamond).toBe(diamondAfterFirst)
    expect(ctx.store().batches).toHaveLength(1)
    expect(ctx.store().records).toHaveLength(1)
  })

  it('不同 requestId 是两笔独立订单（幂等键不能退化成"参数哈希"）', async () => {
    fundWallet(100_000)
    await draw({ poolId: POOL, times: 1, requestId: 'req-a-0001' })
    await draw({ poolId: POOL, times: 1, requestId: 'req-b-0002' })
    expect(ctx.store().batches).toHaveLength(2)
    expect(ctx.store().records).toHaveLength(2)
  })

  it('支付优先级：有免费次数时单抽优先免费（优先级最高，不扣钻石）', async () => {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.freeToday = 1
    wallet.ticket = 5
    wallet.diamond = 1000

    const res = await draw({ poolId: POOL, times: 1, requestId: 'req-free-0001' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.payType).toBe(1)
    expect(result.costAmount).toBe(0)
    expect(result.currency.diamond).toBe(1000)
    expect(result.currency.ticket).toBe(5)
    expect(result.currency.freeToday).toBe(0)
  })

  it('支付优先级：券够时优先扣券（不跨币种混扣）', async () => {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.freeToday = 0
    wallet.ticket = 10
    wallet.diamond = 100_000

    const res = await draw({ poolId: POOL, times: 10, requestId: 'req-ticket-0010' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.payType).toBe(2)
    expect(result.costAmount).toBe(10)
    expect(result.currency.ticket).toBe(0)
    expect(result.currency.diamond).toBe(100_000)
  })

  it('十连券不足时不做"6 券 + 4 钻"：券不够就整单走钻石', async () => {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.freeToday = 0
    wallet.ticket = 6
    wallet.diamond = 100_000

    const res = await draw({ poolId: POOL, times: 10, requestId: 'req-mix-0010' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.payType).toBe(3)
    expect(result.costAmount).toBe(1600)
    expect(result.currency.ticket).toBe(6)
  })

  it('余额不足时返回资源类错误码，且不产生任何批次/记录', async () => {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.freeToday = 0
    wallet.ticket = 0
    wallet.diamond = 100

    const res = await draw({ poolId: POOL, times: 1, requestId: 'req-poor-0001' })
    const envelope = expectEnvelope(res.body)
    // `pickPayMethod` 的兜底顺序是「先判券再判钻」，所以 0 券时给的是 30004。
    // 这不是本层引入的，而是共享领域层刻意的提示优先级（`payPriority.ts` 注释已写明），
    // 前端对 30003/30004 都渲染"去获取资源"的同一个引导，所以不影响体验。
    expect([ERROR_CODE.TICKET_NOT_ENOUGH, ERROR_CODE.DIAMOND_NOT_ENOUGH]).toContain(envelope.code)
    expect(ctx.store().batches).toHaveLength(0)
    expect(ctx.store().records).toHaveLength(0)
    expect(ctx.store().wallets.get(DEMO_USER_ID)!.diamond).toBe(100)
  })

  it('卡池不存在 → 10003；未开放/已结束 → 30001/30002', async () => {
    fundWallet()
    const missing = await draw({ poolId: 'pool_not_exist', times: 1, requestId: 'req-404-0001' })
    expect(expectEnvelope(missing.body).code).toBe(ERROR_CODE.NOT_FOUND)

    // 预告池（未来开池）
    const upcoming = await draw({ poolId: 'pool_ocean', times: 1, requestId: 'req-upcoming-01' })
    expect(expectEnvelope(upcoming.body).code).toBe(ERROR_CODE.POOL_NOT_OPEN)

    // 已结束的池
    const ended = await draw({ poolId: 'pool_aurora', times: 1, requestId: 'req-ended-0001' })
    expect(expectEnvelope(ended.body).code).toBe(ERROR_CODE.POOL_OFFLINE)
  })

  it('新手池 total_limit=50：抽满后再抽返回 30010', async () => {
    fundWallet()
    const pity = ctx.store().pity.get(`${DEMO_USER_ID}:beginner`)!
    pity.usedCount = 49
    // 抽完第 50 抽后 closed=true
    const last = await draw({ poolId: 'pool_beginner', times: 1, requestId: 'req-beginner-50' })
    expect(expectEnvelope(last.body).code).toBe(ERROR_CODE.OK)
    expect(ctx.store().pity.get(`${DEMO_USER_ID}:beginner`)!.closed).toBe(true)

    const beyond = await draw({ poolId: 'pool_beginner', times: 1, requestId: 'req-beginner-51' })
    expect(expectEnvelope(beyond.body).code).toBe(ERROR_CODE.POOL_TOTAL_LIMIT)
  })

  it('主动选择抽卡券但余额不足 → TICKET_NOT_ENOUGH', async () => {
    fundWallet()
    const res = await draw({
      poolId: POOL,
      times: 1,
      requestId: 'req-paytype-01',
      expectPayType: 2,
    })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.TICKET_NOT_ENOUGH)
  })

  it('参数非法（times 非 1/10）→ 10001', async () => {
    fundWallet()
    const res = await draw({ poolId: POOL, times: 5, requestId: 'req-bad-times' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.PARAM_INVALID)
  })
})

describe('保底语义', () => {
  it('硬保底：第 90 抽必出 SSR（跳过轮盘，pityType=2）', async () => {
    fundWallet()
    const pity = ctx.store().pity.get(`${DEMO_USER_ID}:permanent`)!
    pity.sinceLastSsr = 89
    pity.totalDrawCount = 89

    const res = await draw({ poolId: POOL, times: 1, requestId: 'req-hard-pity' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.cards[0]!.rarity).toBe(5)
    expect(result.cards[0]!.isPityTriggered).toBe(true)
    expect(result.cards[0]!.pityType).toBe(2)
    // 出了 5 星后计数归零
    expect(result.pity.sinceLastSsr).toBe(0)
  })

  it('间隔保底是跨抽口径：垫到第 10 抽时**单抽**也必出 ≥SR', async () => {
    fundWallet()
    const pity = ctx.store().pity.get(`${DEMO_USER_ID}:permanent`)!
    // 已连续 9 抽没有 ≥SR，本抽是第 10 抽
    pity.sinceLastSrAbove = 9
    pity.sinceLastSsr = 9

    const res = await draw({ poolId: POOL, times: 1, requestId: 'req-interval-10' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.cards[0]!.rarity).toBeGreaterThanOrEqual(4)
    expect(result.pity.sinceLastSrAbove).toBe(0)
  })

  it('十连内必有 ≥SR（公示的"每 10 次必出 SR 及以上"）', async () => {
    fundWallet()
    const res = await draw({ poolId: POOL, times: 10, requestId: 'req-ten-sr-001' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.cards).toHaveLength(10)
    expect(result.cards.some((card) => card.rarity >= 4)).toBe(true)
    // seq 必须是 1..10 且有序，前端揭示动画依赖它
    expect(result.cards.map((card) => card.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('大保底：歪过一次后下次 5 星必中 UP（pityType=3）', async () => {
    fundWallet()
    const pity = ctx.store().pity.get(`${DEMO_USER_ID}:limited_s1`)!
    pity.upMissCount = 1 // 已达 upMissThreshold
    pity.sinceLastSsr = 89
    pity.totalDrawCount = 89

    const res = await draw({ poolId: POOL_UP, times: 1, requestId: 'req-up-guarantee' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    expect(result.cards[0]!.rarity).toBe(5)
    expect(result.cards[0]!.isUp).toBe(true)
    expect(result.cards[0]!.pityType).toBe(3)
    // 命中 UP 后歪计数归零
    expect(result.pity.upReady).toBe(false)
  })

  it('间隔保底与硬保底同时触发时，硬保底优先（5 星不被降级成 4 星）', async () => {
    fundWallet()
    const pity = ctx.store().pity.get(`${DEMO_USER_ID}:permanent`)!
    pity.sinceLastSsr = 89
    pity.sinceLastSrAbove = 9

    const res = await draw({ poolId: POOL, times: 1, requestId: 'req-both-pity' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)
    expect(result.cards[0]!.rarity).toBe(5)
  })
})

describe('U07 批次详情 / U08 弱网回查', () => {
  it('U07 能按 batchId 取回同一批次，cards 与 U06 完全一致', async () => {
    fundWallet()
    const execute = await draw({ poolId: POOL, times: 10, requestId: 'req-batch-0010' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(execute.body).data)

    const res = await ctx
      .http()
      .get(`/api/v1/draw/batches/${result.batchId}`)
      .set('Authorization', `Bearer ${token}`)
    const batch = expectEnvelope(res.body)
    expect(batch.code).toBe(ERROR_CODE.OK)
    const data = batch.data as { batchId: string; cards: unknown[]; raritySummary: string }
    expect(data.batchId).toBe(result.batchId)
    expect(data.cards).toEqual(result.cards)
    expect(data.raritySummary).toMatch(/^SSR:\d+,SR:\d+,R:\d+$/)
  })

  it('U07 越权访问别人的批次返回 404（不泄露存在性）', async () => {
    fundWallet()
    const execute = await draw({ poolId: POOL, times: 1, requestId: 'req-owner-0001' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(execute.body).data)

    // 直接改库模拟"属于另一个用户的批次"
    const batch = ctx.store().batches.find((row) => row.batchId === result.batchId)!
    batch.userId = 'u_someone_else'

    const res = await ctx
      .http()
      .get(`/api/v1/draw/batches/${result.batchId}`)
      .set('Authorization', `Bearer ${token}`)
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.NOT_FOUND)
  })

  it('U08 未登录拒绝（401）', async () => {
    const res = await ctx.http().get('/api/v1/draw/requests/req-none')
    expect(res.status).toBe(401)
  })

  it('U08 未知 requestId → state=FAILED + failReason=NOT_FOUND（不触发新抽卡）', async () => {
    const res = await ctx
      .http()
      .get('/api/v1/draw/requests/req-unknown-9999')
      .set('Authorization', `Bearer ${token}`)
    const envelope = expectEnvelope(res.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    const status = DrawRequestStatusSchema.parse(envelope.data)
    expect(status.state).toBe('FAILED')
    expect(status.failReason).toBe('NOT_FOUND')
    expect(status.batchId).toBeNull()
  })

  it('U08 查已完成的 requestId → state=DONE 且带 batchId/cards/pity/currency', async () => {
    fundWallet()
    await draw({ poolId: POOL, times: 1, requestId: 'req-status-0001' })

    const res = await ctx
      .http()
      .get('/api/v1/draw/requests/req-status-0001')
      .set('Authorization', `Bearer ${token}`)
    const status = DrawRequestStatusSchema.parse(expectEnvelope(res.body).data)

    expect(status.state).toBe('DONE')
    expect(status.batchId).toBeTruthy()
    expect(status.cards).toHaveLength(1)
    expect(status.pity).not.toBeNull()
    expect(status.currency).not.toBeNull()
    expect(status.preDeducted).toBe(true)
    expect(status.preDeductAmount).toBe(160)
  })
})

describe('可审计性：同 seed 必须重放出同一序列', () => {
  it('用落库的 seed + pitySnapshot 重跑，raritySeq 完全一致', async () => {
    fundWallet()
    const res = await draw({ poolId: POOL, times: 10, requestId: 'req-replay-0010' })
    const result = DrawExecuteResultSchema.parse(expectEnvelope(res.body).data)

    const store = ctx.store()
    const batch = store.batches.find((row) => row.batchId === result.batchId)!
    const snapshotRow = store.records.find((row) => row.batchId === batch.batchId)!

    const poolConfig = POOL_CONFIGS.find((config) => config.id === batch.poolId)!
    const replay = rollTen({
      pool: poolConfig,
      pity: snapshotRow.pitySnapshot,
      rule: RULE,
      rng: createRng(batch.seed),
      // 落库的 seed 必须能由 (userId, requestId) 复算出来，否则审计方拿不到
      times: 10,
    })

    expect(hashSeed(`${DEMO_USER_ID}:req-replay-0010`)).toBe(batch.seed)
    expect(replay.raritySeq).toEqual(batch.raritySeq)
  })
})
