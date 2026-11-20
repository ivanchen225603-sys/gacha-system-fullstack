import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ERROR_CODE } from '@aichar/shared/schema'
import { currentPoolVersion, createTestApp, type TestContext } from './harness.js'

let ctx: TestContext
let auth: string
let token: string
const poolId = 'pool_perm'
async function pool() { return (await ctx.http().get(`/admin/v1/pools/${poolId}`).set('Authorization', auth)).body.data }
async function publish(action: string) {
  const p = await pool()
  return ctx.http().post(`/admin/v1/pools/${poolId}/publish`).set('Authorization', auth)
    .send({ version: p.version, action, reason: 'configuration closure regression' })
}
async function update(input: Record<string, unknown>) {
  const p = await pool()
  return ctx.http().put(`/admin/v1/pools/${poolId}`).set('Authorization', auth).send({ version: p.version, ...input })
}
async function draw(requestId: string) {
  return ctx.http().post('/api/v1/draw/execute').set('Authorization', `Bearer ${token}`)
    .send({ poolId, times: 1, requestId, expectPayType: 3, expectedPoolVersion: await currentPoolVersion(ctx, poolId) })
}

describe('发布配置闭环（真实 HTTP / 内存）', () => {
  beforeEach(async () => {
    ctx = await createTestApp()
    token = await ctx.token()
    auth = `Bearer ${(await ctx.http().post('/admin/v1/auth/login').send({ username: 'admin', password: 'admin123' })).body.data.accessToken}`
  })
  afterEach(async () => { await ctx?.app.close(); await ctx?.infra.close() })

  it('草稿隔离，发布后单价/版本同源，主动钻石扣费不消耗券；下线后幂等回放仍成功', async () => {
    const original = (await ctx.http().get(`/api/v1/pools/${poolId}`)).body.data
    expect((await publish('DRAFT')).body.code).toBe(0)
    expect((await update({ costSingle: 37, costTen: 370 })).body.code).toBe(0)
    expect((await ctx.http().get(`/api/v1/pools/${poolId}`)).body.data.costSingle).toBe(original.costSingle)
    const live = await publish('ONLINE')
    expect(live.body.code).toBe(0)
    const detail = (await ctx.http().get(`/api/v1/pools/${poolId}`)).body.data
    expect(detail.costSingle).toBe(37)
    expect(detail.poolVersion).toBe(live.body.data.version)
    const result = await draw('config-first')
    expect(result.body.code).toBe(0)
    expect(result.body.data).toMatchObject({ costAmount: 37, payType: 3, poolVersion: detail.poolVersion, ruleVersion: detail.ruleVersion })
    expect(result.body.data.currency.ticket).toBe(12)
    expect((await publish('OFFLINE')).body.code).toBe(0)
    expect((await draw('config-first')).body.data).toEqual(result.body.data)
    expect((await draw('config-new')).body.code).toBe(ERROR_CODE.POOL_OFFLINE)
    const records = (await ctx.http().get('/admin/v1/draw/records?requestId=config-first').set('Authorization', auth)).body.data.list
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ requestId: 'config-first', poolVersion: detail.poolVersion, ruleVersion: detail.ruleVersion })
    const replay = await ctx.http().get(`/admin/v1/draw/records/${records[0].recordId}/replay`).set('Authorization', auth).send({})
    expect(replay.body.data).toMatchObject({ consistent: true, configurationSource: 'recorded-snapshot' })
  })

  it('草稿保存递增版本，拒绝陈旧保存、保底组变更与不一致十连价格', async () => {
    await publish('DRAFT')
    const stale = await pool()
    expect((await update({ costSingle: 40, costTen: 400 })).body.code).toBe(0)
    expect((await ctx.http().put(`/admin/v1/pools/${poolId}`).set('Authorization', auth).send({ ...stale, name: 'stale' })).body.code).toBe(ERROR_CODE.CONFIG_INVALID)
    expect((await update({ pityGroup: 'would-reset-pity' })).body.code).toBe(ERROR_CODE.CONFIG_INVALID)
    await update({ costTen: 1 })
    expect((await publish('ONLINE')).body.code).toBe(ERROR_CODE.CONFIG_INVALID)
    expect((await draw('invalid-config')).body.code).toBe(ERROR_CODE.POOL_OFFLINE)
  })

  it('涨价后拒绝旧报价且不扣款，原请求重放先于报价版本检查', async () => {
    const initial = (await ctx.http().get(`/api/v1/pools/${poolId}`)).body.data
    const quotedDraw = (requestId: string, expectedPoolVersion: number) => ctx.http().post('/api/v1/draw/execute')
      .set('Authorization', `Bearer ${token}`).send({ poolId, times: 1, requestId, expectPayType: 3, expectedPoolVersion })
    const first = await quotedDraw('quoted-original', initial.poolVersion)
    expect(first.body.code).toBe(0)
    await publish('DRAFT')
    await update({ costSingle: initial.costSingle + 10, costTen: (initial.costSingle + 10) * 10 })
    const live = await publish('ONLINE')
    const before = structuredClone([...ctx.store().wallets.values()])
    const stale = await quotedDraw('quoted-stale-new', initial.poolVersion)
    expect(stale.body.code).toBe(ERROR_CODE.CONFIG_INVALID)
    expect(stale.body.message).toContain('本次未扣费')
    expect([...ctx.store().wallets.values()]).toEqual(before)
    expect(ctx.store().records).toHaveLength(1)
    expect((await quotedDraw('quoted-original', initial.poolVersion)).body.data).toEqual(first.body.data)
    const confirmed = await quotedDraw('quoted-confirmed', live.body.data.version)
    expect(confirmed.body.code).toBe(0)
    expect(confirmed.body.data.costAmount).toBe(initial.costSingle + 10)
  })

  it('缺报价版本的新请求拒绝且不扣款，缺版本的旧已结算请求仍可回放', async () => {
    // Deliberately use raw HTTP here: no helper may inject the missing version.
    const rawDraw = (requestId: string) => ctx.http().post('/api/v1/draw/execute')
      .set('Authorization', `Bearer ${token}`).send({ poolId, times: 1, requestId, expectPayType: 3 })
    const before = structuredClone([...ctx.store().wallets.values()])
    const beforeAux = structuredClone({ pity: [...ctx.store().pity], ledger: ctx.store().ledger, batches: ctx.store().batches })
    const refused = await rawDraw('legacy-new-unquoted')
    expect(refused.body.code).toBe(ERROR_CODE.CONFIG_INVALID)
    expect(refused.body.message).toContain('请更新客户端')
    expect([...ctx.store().wallets.values()]).toEqual(before)
    expect({ pity: [...ctx.store().pity], ledger: ctx.store().ledger, batches: ctx.store().batches }).toEqual(beforeAux)
    expect(ctx.store().records).toHaveLength(0)
    expect(ctx.store().idem.size).toBe(0)
    const first = await draw('legacy-settled-replay')
    expect(first.body.code).toBe(0)
    await publish('OFFLINE')
    const settledWallet = structuredClone([...ctx.store().wallets.values()])
    expect((await rawDraw('legacy-settled-replay')).body.data).toEqual(first.body.data)
    expect([...ctx.store().wallets.values()]).toEqual(settledWallet)
    expect(ctx.store().records).toHaveLength(1)
  })

  it('拒绝空 SSR 回退候选，配置失败不改变余额或产生记录', async () => {
    const before = structuredClone([...ctx.store().wallets.values()])
    await publish('DRAFT')
    expect((await update({ pool5: [], up5: ['c5_01'] })).body.code).toBe(0)
    expect((await publish('ONLINE')).body.code).toBe(ERROR_CODE.CONFIG_INVALID)
    expect((await draw('empty-pool-rejected')).body.code).toBe(ERROR_CODE.POOL_OFFLINE)
    expect([...ctx.store().wallets.values()]).toEqual(before)
    expect(ctx.store().records).toHaveLength(0)
  })

  it('新规则概率/保底文案来自发布快照，历史记录仍用原规则重放', async () => {
    const first = await draw('before-rule')
    expect(first.body.code).toBe(0)
    await publish('DRAFT')
    const rule = await ctx.http().post('/admin/v1/guarantee-rules').set('Authorization', auth)
      .send({ ruleVersion: 'closure-v2', hardAt: 20, softStartAt: 10, baseRate5: 0.05 })
    expect(rule.body.code).toBe(0)
    await update({ ruleVersion: 'closure-v2' })
    expect((await publish('ONLINE')).body.code).toBe(0)
    const detail = (await ctx.http().get(`/api/v1/pools/${poolId}`)).body.data
    expect(detail.pityProgress.hardAt).toBe(20)
    const rates = (await ctx.http().get(`/api/v1/pools/${poolId}/rates`)).body.data
    expect(rates.ruleVersion).toBe('closure-v2')
    expect(rates.rarityRates.find((r: { rarity: number }) => r.rarity === 5).baseRate).toBe(0.05)
    expect(rates.guaranteeText.join(' ')).toContain('20')
    expect((await draw('after-rule')).body.data.ruleVersion).toBe('closure-v2')
    const records = (await ctx.http().get('/admin/v1/draw/records?requestId=before-rule').set('Authorization', auth)).body.data.list
    const replay = await ctx.http().get(`/admin/v1/draw/records/${records[0].recordId}/replay`).set('Authorization', auth).send({})
    expect(replay.body.data).toMatchObject({ consistent: true, ruleVersion: first.body.data.ruleVersion })
  })
})
