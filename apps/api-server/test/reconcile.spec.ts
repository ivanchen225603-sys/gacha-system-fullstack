/**
 * 对账工具测试（`src/infra/reconcile.ts`）。
 *
 * 分两层，缺一不可：
 *  1. **纯函数层**：手工构造快照，逐条证明「每一类不一致都能被抓到」。
 *     这一层价值最高——对账工具最怕的不是漏报，而是**永远 PASS**（假阴性）。
 *     所以每个校验都配一个"故意弄坏"的用例。
 *  2. **集成层**：真的起应用、真的抽卡、再从内存仓储取快照对账。
 *     证明快照构建器与真实写入路径对得上（字段名/排序方向搞错也会让工具永久 PASS）。
 *
 * 注意：内存驱动下 `PG_HISTORY_LIMIT` 不生效（没有装载裁剪），所以这里的
 * 批次/记录数量校验是精确的。PG 路径由 `snapshotFromPg` 走 SQL 聚合，同样精确。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { checkReconcile, snapshotFromMemory, type ReconcileSnapshot } from '../src/infra/reconcile.js'
import { currentPoolVersion, createTestApp, resetState, type TestContext } from './harness.js'
import { DEMO_USER_ID } from '../src/infra/seed.js'

/** 干净快照：一个用户、一条流水、一个批次两条记录、一组保底 */
function cleanSnapshot(): ReconcileSnapshot {
  return {
    source: 'memory',
    wallets: [{ userId: 'u1', diamond: 840, ticket: 0, dust: 0 }],
    ledger: [
      { userId: 'u1', currency: 1, changeAmount: 1000, balanceAfter: 1000 },
      { userId: 'u1', currency: 1, changeAmount: -160, balanceAfter: 840 },
    ],
    batches: [{ batchId: 'b1', userId: 'u1', requestId: 'r1', times: 2 }],
    records: [
      { recordId: 'rc1', userId: 'u1', batchId: 'b1', poolId: 'pool_perm' },
      { recordId: 'rc2', userId: 'u1', batchId: 'b1', poolId: 'pool_perm' },
    ],
    pity: [{ userId: 'u1', pityGroup: 'permanent', totalDrawCount: 2 }],
    outboxPending: 0,
  }
}

function statusOf(snapshot: ReconcileSnapshot, id: string): string {
  const report = checkReconcile(snapshot)
  const found = report.checks.find((item) => item.id === id)
  if (!found) throw new Error(`检查项 ${id} 不存在`)
  return found.status
}

describe('对账 · 纯函数层', () => {
  it('干净数据全部通过', () => {
    const report = checkReconcile(cleanSnapshot())
    expect(report.ok).toBe(true)
    expect(report.checks.filter((item) => item.status === 'fail')).toHaveLength(0)
    expect(report.stats.batches).toBe(1)
    expect(report.stats.records).toBe(2)
  })

  it('流水链断链会被抓到（C1）', () => {
    const snapshot = cleanSnapshot()
    // 第二条流水的 balanceAfter 被改成 999，与 1000-160=840 不符
    snapshot.ledger[1] = { ...snapshot.ledger[1], balanceAfter: 999 }
    expect(statusOf(snapshot, 'ledger.chain')).toBe('fail')
  })

  it('绕过 AssetService 直接改钱包会被抓到（C2）', () => {
    const snapshot = cleanSnapshot()
    snapshot.wallets[0] = { ...snapshot.wallets[0], diamond: 940 }
    expect(statusOf(snapshot, 'wallet.terminal')).toBe('fail')
  })

  it('负余额会被抓到（C3）', () => {
    const snapshot = cleanSnapshot()
    snapshot.wallets[0] = { ...snapshot.wallets[0], diamond: -1 }
    expect(statusOf(snapshot, 'wallet.nonneg')).toBe('fail')
  })

  it('批次抽数与记录数不符会被抓到（C4）', () => {
    const snapshot = cleanSnapshot()
    snapshot.batches[0] = { ...snapshot.batches[0], times: 10 }
    expect(statusOf(snapshot, 'batch.recordCount')).toBe('fail')
  })

  it('保底计数与实际抽数不符会被抓到（C5）', () => {
    const snapshot = cleanSnapshot()
    snapshot.pity[0] = { ...snapshot.pity[0], totalDrawCount: 5 }
    expect(statusOf(snapshot, 'pity.drawCount')).toBe('fail')
  })

  it('保底按共享组聚合：不同池共享同组时抽数要合并（C5）', () => {
    const snapshot = cleanSnapshot()
    // pool_star 与 pool_perm 的 pityGroup 不同，这里换成一个共享组的池：
    // pool_star / pool_ocean / pool_aurora 都属于 limited_s1
    snapshot.records = [
      { recordId: 'rc1', userId: 'u1', batchId: 'b1', poolId: 'pool_star' },
      { recordId: 'rc2', userId: 'u1', batchId: 'b1', poolId: 'pool_aurora' },
    ]
    snapshot.pity = [{ userId: 'u1', pityGroup: 'limited_s1', totalDrawCount: 2 }]
    expect(statusOf(snapshot, 'pity.drawCount')).toBe('pass')
    // 组内少算一条就要报错
    snapshot.pity = [{ userId: 'u1', pityGroup: 'limited_s1', totalDrawCount: 1 }]
    expect(statusOf(snapshot, 'pity.drawCount')).toBe('fail')
  })

  it('记录找不到批次、或用户串了会被抓到（C6）', () => {
    const missing = cleanSnapshot()
    missing.records[0] = { ...missing.records[0], batchId: 'not-exist' }
    expect(statusOf(missing, 'record.batchRef')).toBe('fail')

    const crossUser = cleanSnapshot()
    crossUser.records[0] = { ...crossUser.records[0], userId: 'u2' }
    expect(statusOf(crossUser, 'record.batchRef')).toBe('fail')
  })

  it('幂等键被击穿（同用户同 requestId 两条批次）会被抓到（C7）', () => {
    const snapshot = cleanSnapshot()
    snapshot.batches.push({ batchId: 'b2', userId: 'u1', requestId: 'r1', times: 2 })
    snapshot.records.push(
      { recordId: 'rc3', userId: 'u1', batchId: 'b2', poolId: 'pool_perm' },
      { recordId: 'rc4', userId: 'u1', batchId: 'b2', poolId: 'pool_perm' },
    )
    snapshot.pity[0] = { ...snapshot.pity[0], totalDrawCount: 4 }
    expect(statusOf(snapshot, 'batch.idempotency')).toBe('fail')
  })

  it('同 requestId 但不同用户不算违约（幂等键按用户隔离）', () => {
    const snapshot = cleanSnapshot()
    snapshot.wallets.push({ userId: 'u2', diamond: 0, ticket: 0, dust: 0 })
    snapshot.batches.push({ batchId: 'b2', userId: 'u2', requestId: 'r1', times: 0 })
    expect(statusOf(snapshot, 'batch.idempotency')).toBe('pass')
  })

  it('空库不算失败，只是各检查项 skip', () => {
    const empty: ReconcileSnapshot = {
      source: 'memory',
      wallets: [],
      ledger: [],
      batches: [],
      records: [],
      pity: [],
      outboxPending: 0,
    }
    const report = checkReconcile(empty)
    expect(report.ok).toBe(true)
    expect(report.checks.every((item) => item.status === 'skip')).toBe(true)
  })

  it('失败样本最多保留 5 条（避免刷爆终端）', () => {
    const snapshot = cleanSnapshot()
    snapshot.wallets = Array.from({ length: 9 }, (_, index) => ({
      userId: `u${index}`,
      diamond: 1,
      ticket: 0,
      dust: 0,
    }))
    snapshot.ledger = snapshot.wallets.map((wallet) => ({
      userId: wallet.userId,
      currency: 1,
      changeAmount: 0,
      balanceAfter: 0,
    }))
    const report = checkReconcile(snapshot)
    const terminal = report.checks.find((item) => item.id === 'wallet.terminal')
    expect(terminal?.status).toBe('fail')
    expect(terminal?.samples.length).toBe(5)
  })
})

describe('对账 · 真实抽卡后（内存驱动）', () => {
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

  /** 用种子账号真的打一次十连 + 一次单抽（强制走钻石，才有钻石流水可校验） */
  async function drawRealBatches(): Promise<void> {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)
    if (!wallet) throw new Error('种子钱包不存在')
    wallet.diamond = 100_000
    // 种子给了 12 张抽卡券；不清零的话抽卡会优先扣券，
    // 钻石就一直不会有流水，`wallet.terminal` 也就没有可比对的流（校验会静默跳过）。
    wallet.ticket = 0
    wallet.freeToday = 0
    const poolVersion = await currentPoolVersion(ctx, 'pool_perm')
    for (const [times, requestId] of [
      [10, 'reconcile-ten'],
      [1, 'reconcile-one'],
    ] as const) {
      const res = await ctx
        .http()
        .post('/api/v1/draw/execute')
        .set('Authorization', `Bearer ${token}`)
        .send({ expectedPoolVersion: poolVersion, poolId: 'pool_perm', times, requestId })
      const body = res.body as { code: number; message: string }
      expect(body.code, `抽卡失败：${body.message}`).toBe(0)
    }
  }

  it('真实抽卡后对账 PASS', async () => {
    await drawRealBatches()
    const snapshot = snapshotFromMemory(ctx.store())
    const report = checkReconcile(snapshot)

    // 先确认真的取到数据了，否则"全 PASS"毫无意义
    expect(report.stats.batches).toBe(2)
    expect(report.stats.records).toBe(11)
    expect(report.stats.ledgerRows).toBeGreaterThan(0)

    expect(report.checks.filter((item) => item.status === 'fail')).toHaveLength(0)
    expect(report.ok).toBe(true)
  })

  it('抽卡后手工篡改钱包余额，对账必须报 FAIL', async () => {
    await drawRealBatches()
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)
    if (!wallet) throw new Error('钱包不存在')
    // 模拟"某处绕过 AssetService 直接改余额"
    wallet.diamond += 500

    const report = checkReconcile(snapshotFromMemory(ctx.store()))
    expect(report.ok).toBe(false)
    const terminal = report.checks.find((item) => item.id === 'wallet.terminal')
    expect(terminal?.status).toBe('fail')
  })

  it('抽卡后删掉一条抽卡记录，批次数量校验必须报 FAIL', async () => {
    await drawRealBatches()
    const store = ctx.store()
    store.records.splice(0, 1)

    const report = checkReconcile(snapshotFromMemory(store))
    expect(report.ok).toBe(false)
    expect(report.checks.find((item) => item.id === 'batch.recordCount')?.status).toBe('fail')
  })

  /**
   * 新注册用户走完整生命周期后必须自洽。
   *
   * 这个用例来自一次**真实的 CI 失败**（PG 模式）：
   * 对账在演示库里发现某个临时用户「抽卡券 钱包 0，末条流水 1」。
   * 该用户是浏览器验收时新建的，注册赠券 1 张（走 grant，有流水），随后首抽。
   * 用内存驱动复现同一业务路径，可以把「业务逻辑错」和「PG 持久化错」区分开。
   */
  it('新注册用户首抽后对账 PASS（注册赠券 + 首抽）', async () => {
    const phone = `138${String(Date.now()).slice(-8)}`
    const login = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ type: 'sms', phone, code: '123456' })
    const loginBody = login.body as { code: number; data?: { accessToken: string; profile: { userId: string } } }
    expect(loginBody.code, `注册/登录失败：${JSON.stringify(login.body)}`).toBe(0)
    const freshToken = loginBody.data?.accessToken
    if (!freshToken) throw new Error('没有拿到 accessToken')

    const poolVersion = await currentPoolVersion(ctx, 'pool_perm')
    const draw = await ctx
      .http()
      .post('/api/v1/draw/execute')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({ expectedPoolVersion: poolVersion, poolId: 'pool_perm', times: 1, requestId: `fresh-${Date.now()}` })
    const drawBody = draw.body as { code: number; message: string }
    expect(drawBody.code, `首抽失败：${drawBody.message}`).toBe(0)

    const report = checkReconcile(snapshotFromMemory(ctx.store()))
    const walletTerminal = report.checks.find((item) => item.id === 'wallet.terminal')
    expect(
      walletTerminal?.samples,
      `新用户钱包与流水不一致：${JSON.stringify(walletTerminal?.samples)}`,
    ).toHaveLength(0)
    expect(report.ok).toBe(true)
  })
})
