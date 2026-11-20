/**
 * 后台接口测试（B01~B17）。
 *
 * 三个重点，都是"后台独有的风险"，用户端测不到：
 *  1. **鉴权隔离**：用户的 access token 不能打后台（同密钥不同语义）；
 *  2. **配置不可变**：在线池 / 生效规则不可直接改，只能走"新建版本 → 发布"；
 *  3. **可审计**：写操作必须留痕，且 `B11 一键重放` 要能复现线上结果。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ERROR_CODE } from '@aichar/shared/schema'
import { currentPoolVersion, createTestApp, expectEnvelope, resetState, type TestContext } from './harness.js'
import { DEMO_USER_ID } from '../src/infra/seed.js'

let ctx: TestContext
let adminToken: string
let userToken: string

beforeAll(async () => {
  ctx = await createTestApp()
  userToken = await ctx.token()
  adminToken = await login()
})

afterAll(async () => {
  await ctx.app.close()
})

beforeEach(() => {
  resetState(ctx)
})

async function login(username = 'admin', password = 'admin123'): Promise<string> {
  const res = await ctx.http().post('/admin/v1/auth/login').send({ username, password })
  const envelope = expectEnvelope(res.body)
  if (envelope.code !== ERROR_CODE.OK) throw new Error(`后台登录失败：${envelope.message}`)
  return (envelope.data as { accessToken: string }).accessToken
}

const admin = (path: string) => ctx.http().get(path).set('Authorization', `Bearer ${adminToken}`)

describe('B01 后台登录与鉴权隔离', () => {
  it('账号密码正确 → 返回 token 与权限点', async () => {
    const res = await ctx.http().post('/admin/v1/auth/login').send({ username: 'admin', password: 'admin123' })
    const envelope = expectEnvelope(res.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    expect(res.status).toBe(200)
    const data = envelope.data as { accessToken: string; expiresIn: number; admin: { role: string; permissions: string[] } }
    expect(data.accessToken).toBeTruthy()
    expect(data.admin.role).toBe('super_admin')
    expect(data.admin.permissions).toContain('pool:publish')
  })

  it('密码错误 → 401，且不签发 token', async () => {
    const res = await ctx.http().post('/admin/v1/auth/login').send({ username: 'admin', password: 'wrong' })
    expect(res.status).toBe(401)
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.UNAUTHORIZED)
  })

  it('用户 access token 打后台 → 403（同密钥不同语义，必须隔离）', async () => {
    const res = await ctx.http().get('/admin/v1/pools').set('Authorization', `Bearer ${userToken}`)
    expect(res.status).toBe(403)
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.NO_PERMISSION)
  })

  it('不带 token 打后台 → 401', async () => {
    const res = await ctx.http().get('/admin/v1/pools')
    expect(res.status).toBe(401)
  })

  it('运营角色没有 rbac:write 权限 → 403', async () => {
    const opsToken = await login('ops', 'ops123')
    const res = await ctx
      .http()
      .get('/admin/v1/users')
      .set('Authorization', `Bearer ${opsToken}`)
    expect(res.status).toBe(403)
  })
})

describe('B02 卡池 CRUD', () => {
  it('列表返回全部卡池，含版本与状态', async () => {
    const res = await admin('/admin/v1/pools')
    const data = expectEnvelope(res.body).data as { list: Array<{ id: string; version: number }> }
    expect(data.list.length).toBeGreaterThanOrEqual(5)
    expect(data.list[0]!.version).toBe(1)
  })

  it('新建草稿 → 默认 status=0，code 唯一性校验生效', async () => {
    const created = await ctx
      .http()
      .post('/admin/v1/pools')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'pool_admin_test',
        name: '后台测试池',
        type: 2,
        pityGroup: 'limited_admin',
        pool5: ['c5_01'],
        pool4: ['c4_01'],
        pool3: ['c3_01'],
        pool2: ['c2_01'],
      })
    const envelope = expectEnvelope(created.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    expect((envelope.data as { status: number }).status).toBe(0)

    const dup = await ctx
      .http()
      .post('/admin/v1/pools')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'pool_admin_test', name: '重复', type: 2, pityGroup: 'x' })
    expect(expectEnvelope(dup.body).code).toBe(ERROR_CODE.CONFIG_INVALID)
  })

  it('引用不存在的卡牌 → 40002（配置校验前置，避免上线后才炸）', async () => {
    const res = await ctx
      .http()
      .post('/admin/v1/pools')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'pool_bad_card', name: '坏配置', type: 1, pityGroup: 'g', pool5: ['nope_999'] })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.CONFIG_INVALID)
  })

  it('在线卡池不可直接改（必须走发布流程）→ 40004', async () => {
    const res = await ctx
      .http()
      .put('/admin/v1/pools/pool_star')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '偷偷改名' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.RULE_IMMUTABLE)
  })
})

describe('B03 卡牌 CRUD', () => {
  it('列表按稀有度过滤', async () => {
    const res = await admin('/admin/v1/cards?rarity=5&size=100')
    const data = expectEnvelope(res.body).data as { list: Array<{ rarity: number }> }
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.list.every((card) => card.rarity === 5)).toBe(true)
  })

  it('新增卡牌并立即可查', async () => {
    const created = await ctx
      .http()
      .post('/admin/v1/cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '测试新卡', rarity: 4, style: 'gold', color: '#ffcc00' })
    const envelope = expectEnvelope(created.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    const card = envelope.data as { id: string; name: string }

    const detail = await admin(`/admin/v1/cards/${card.id}`)
    expect((expectEnvelope(detail.body).data as { name: string }).name).toBe('测试新卡')
  })
})

describe('B04 保底规则', () => {
  it('列表带当前生效版本', async () => {
    const res = await admin('/admin/v1/guarantee-rules')
    const data = expectEnvelope(res.body).data as { list: unknown[]; effectiveVersion: string }
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.effectiveVersion).toBeTruthy()
  })

  it('生效中的规则不可修改 → 40004', async () => {
    const list = await admin('/admin/v1/guarantee-rules')
    const effectiveVersion = (expectEnvelope(list.body).data as { effectiveVersion: string }).effectiveVersion
    const res = await ctx
      .http()
      .post('/admin/v1/guarantee-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ruleVersion: effectiveVersion, hardAt: 80 })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.RULE_IMMUTABLE)
  })

  it('新建规则版本可成功；软保底晚于硬保底 → 40002', async () => {
    const ok = await ctx
      .http()
      .post('/admin/v1/guarantee-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ruleVersion: 'RULE-TEST-v9', hardAt: 80, softStartAt: 70 })
    expect(expectEnvelope(ok.body).code).toBe(ERROR_CODE.OK)

    const bad = await ctx
      .http()
      .post('/admin/v1/guarantee-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ruleVersion: 'RULE-TEST-v10', hardAt: 80, softStartAt: 90 })
    expect(expectEnvelope(bad.body).code).toBe(ERROR_CODE.CONFIG_INVALID)
  })
})

describe('B05 权重 / B06 排期', () => {
  it('批量设置权重：把卡移入/移出分组', async () => {
    // 先建一个草稿池（在线池不让改）
    const created = await ctx
      .http()
      .post('/admin/v1/pools')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'pool_w_test', name: '权重测试', type: 1, pityGroup: 'g_w', pool5: ['c5_01'] })
    const poolId = (expectEnvelope(created.body).data as { id: string }).id

    const res = await ctx
      .http()
      .post(`/admin/v1/pools/${poolId}/weights`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        entries: [
          { cardId: 'c5_02', group: 'up5', weight: 1 },
          { cardId: 'c5_01', group: 'pool5', weight: 0 },
          { cardId: 'c5_03', group: 'pool5', weight: 1 },
        ],
        reason: '调整 UP 组',
      })
    const envelope = expectEnvelope(res.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)

    const detail = await admin(`/admin/v1/pools/${poolId}`)
    const pool = expectEnvelope(detail.body).data as { up5: string[]; pool5: string[]; hasUp: boolean }
    expect(pool.up5).toContain('c5_02')
    expect(pool.hasUp).toBe(true)
    expect(pool.pool5).toContain('c5_03')
  })

  it('排期：结束早于开始 → 40002；合法窗口写入生效', async () => {
    const created = await ctx
      .http()
      .post('/admin/v1/pools')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'pool_s_test', name: '排期测试', type: 2, pityGroup: 'g_s' })
    const poolId = (expectEnvelope(created.body).data as { id: string }).id

    const bad = await ctx
      .http()
      .put(`/admin/v1/pools/${poolId}/schedule`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ windows: [{ startAt: 2_000_000, endAt: 1_000_000 }] })
    expect(expectEnvelope(bad.body).code).toBe(ERROR_CODE.CONFIG_INVALID)

    const good = await ctx
      .http()
      .put(`/admin/v1/pools/${poolId}/schedule`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ windows: [{ startAt: 1_000_000, endAt: 2_000_000 }], reason: '排期' })
    const data = expectEnvelope(good.body).data as { startAt: number; endAt: number; timezone: string }
    expect(data.startAt).toBe(1_000_000)
    expect(data.endAt).toBe(2_000_000)
    expect(data.timezone).toBeTruthy()
  })
})

describe('B07 规则模拟（发布门禁）', () => {
  it('默认 10 万抽：实测出货率落在公示区间，耗时可控', async () => {
    const res = await ctx
      .http()
      .post('/admin/v1/pools/pool_star/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sampleSize: 100_000 })
    const envelope = expectEnvelope(res.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    const data = envelope.data as {
      sampleSize: number
      ssrRate: number
      srRate: number
      rRate: number
      expectedSsrRate: number
      deviation: number
      passes: boolean
      elapsedMs: number
    }
    expect(data.sampleSize).toBe(100_000)
    // 综合概率应当明显高于基础概率（软保底 + 硬保底抬高）
    expect(data.ssrRate).toBeGreaterThan(data.expectedSsrRate * 0.5)
    expect(data.ssrRate).toBeLessThan(0.05)
    expect(data.deviation).toBeLessThan(0.01)
    expect(typeof data.passes).toBe('boolean')
  })

  it('把基础概率改坏的规则 → 偏差超阈值、passes=false（门禁真的会拦）', async () => {
    await ctx
      .http()
      .post('/admin/v1/guarantee-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ruleVersion: 'RULE-BAD-v1', baseRate5: 0.05 })
    const res = await ctx
      .http()
      .post('/admin/v1/pools/pool_star/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ruleVersion: 'RULE-BAD-v1', sampleSize: 50_000 })
    const data = expectEnvelope(res.body).data as { deviation: number; passes: boolean }
    expect(data.deviation).toBeGreaterThan(0.0005)
    expect(data.passes).toBe(false)
  })
})

describe('B08 发布 / B09 版本历史', () => {
  it('版本号不匹配 → 40002（乐观锁，防覆盖别人的修改）', async () => {
    const res = await ctx
      .http()
      .post('/admin/v1/pools/pool_perm/publish')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: 99, action: 'ONLINE', reason: 'x' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.CONFIG_INVALID)
  })

  it('下线 → 版本 +1，历史可查，审计留痕', async () => {
    const before = await admin('/admin/v1/pools/pool_perm')
    const version = (expectEnvelope(before.body).data as { version: number }).version

    const res = await ctx
      .http()
      .post('/admin/v1/pools/pool_perm/publish')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version, action: 'OFFLINE', reason: '运营下线测试' })
    const envelope = expectEnvelope(res.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    const data = envelope.data as { version: number; status: number; action: string }
    expect(data.version).toBe(version + 1)
    expect(data.status).toBe(3)
    expect(data.action).toBe('OFFLINE')

    const versions = await admin('/admin/v1/pools/pool_perm/versions')
    const history = expectEnvelope(versions.body).data as {
      currentVersion: number
      list: Array<{ action: string; reason: string }>
    }
    expect(history.currentVersion).toBe(version + 1)
    expect(history.list[0]!.action).toBe('OFFLINE')
    expect(history.list[0]!.reason).toBe('运营下线测试')

    const audit = await admin('/admin/v1/audit-logs?action=publish')
    const logs = expectEnvelope(audit.body).data as { list: Array<{ targetId: string }> }
    expect(logs.list.some((row) => row.targetId === 'pool_perm')).toBe(true)
    // Publishing now affects actual draws; restore this shared fixture for later tests.
    const restored = await ctx.http().post('/admin/v1/pools/pool_perm/publish')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: data.version, action: 'ONLINE', reason: 'restore fixture after offline test' })
    expect(restored.body.code).toBe(0)
  })

  it('灰度比例越界 → 40002', async () => {
    const before = await admin('/admin/v1/pools/pool_star')
    const version = (expectEnvelope(before.body).data as { version: number }).version
    const res = await ctx
      .http()
      .post('/admin/v1/pools/pool_star/publish')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version, action: 'GRAY', grayRatio: 100, reason: 'x' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.CONFIG_INVALID)
  })
})

describe('B10 流水查询 / B11 一键重放', () => {
  /** 先真实抽一次，才有可重放的批次 */
  async function drawOnce(requestId: string): Promise<string> {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.diamond = 100_000
    wallet.freeToday = 0
    const res = await ctx
      .http()
      .post('/api/v1/draw/execute')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ expectedPoolVersion: await currentPoolVersion(ctx, 'pool_perm'), poolId: 'pool_perm', times: 10, requestId })
    const envelope = expectEnvelope(res.body)
    if (envelope.code !== ERROR_CODE.OK) throw new Error(`抽卡失败：${envelope.message}`)
    return (envelope.data as { batchId: string }).batchId
  }

  it('B10 多条件查询流水', async () => {
    await drawOnce('admin-suite-draw-01')
    const res = await admin(`/admin/v1/draw/records?userId=${DEMO_USER_ID}&size=100`)
    const data = expectEnvelope(res.body).data as {
      list: Array<{ userId: string; rarity: number }>
      total: number
    }
    expect(data.total).toBe(10)
    expect(data.list.every((row) => row.userId === DEMO_USER_ID)).toBe(true)
  })

  it('B11 一键重放：用落库 seed + 快照重跑，raritySeq 完全一致', async () => {
    await drawOnce('admin-suite-replay-01')
    const list = await admin(`/admin/v1/draw/records?size=1&userId=${DEMO_USER_ID}`)
    const recordId = (expectEnvelope(list.body).data as { list: Array<{ recordId: string }> }).list[0]!.recordId

    const res = await admin(`/admin/v1/draw/records/${recordId}/replay`)
    const envelope = expectEnvelope(res.body)
    expect(envelope.code).toBe(ERROR_CODE.OK)
    const data = envelope.data as {
      consistent: boolean
      storedSeq: number[]
      replayedSeq: number[]
      diffs: unknown[]
      seed: number
    }
    expect(data.consistent).toBe(true)
    expect(data.diffs).toHaveLength(0)
    expect(data.replayedSeq).toEqual(data.storedSeq)
    expect(data.storedSeq).toHaveLength(10)
  })

  it('B11 记录不存在 → 10003', async () => {
    const res = await admin('/admin/v1/draw/records/r-nope/replay')
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.NOT_FOUND)
  })
})

describe('B12/B13 库存', () => {
  it('调整库存需审批单号；调整后余量随之变化', async () => {
    const before = await admin('/admin/v1/stocks')
    expect(Array.isArray(expectEnvelope(before.body).data)).toBe(false)

    const missingApproval = await ctx
      .http()
      .post('/admin/v1/stocks/pool_star/c5_01/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ delta: 10, reason: '补货' })
    expect(expectEnvelope(missingApproval.body).code).toBe(ERROR_CODE.PARAM_INVALID)

    const ok = await ctx
      .http()
      .post('/admin/v1/stocks/pool_star/c5_01/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ delta: 10, reason: '补货', approvalId: 'AP-0001' })
    const data = expectEnvelope(ok.body).data as { totalStock: number; remaining: number }
    expect(data.totalStock).toBe(10)

    const list = await admin('/admin/v1/stocks')
    const rows = (expectEnvelope(list.body).data as { list: Array<{ cardId: string; totalStock: number }> }).list
    expect(rows.some((row) => row.cardId === 'c5_01' && row.totalStock === 10)).toBe(true)
  })

  it('扣减到负数 → 40002', async () => {
    const res = await ctx
      .http()
      .post('/admin/v1/stocks/pool_star/c5_02/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ delta: -5, reason: '扣减', approvalId: 'AP-0002' })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.CONFIG_INVALID)
  })
})

describe('B14 看板 / B15 实时', () => {
  it('B14 总览：抽卡数与稀有度加总自洽', async () => {
    const wallet = ctx.store().wallets.get(DEMO_USER_ID)!
    wallet.diamond = 100_000
    wallet.freeToday = 0
    await ctx
      .http()
      .post('/api/v1/draw/execute')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ expectedPoolVersion: await currentPoolVersion(ctx, 'pool_perm'), poolId: 'pool_perm', times: 10, requestId: 'admin-suite-overview' })

    const res = await admin('/admin/v1/dashboard/overview?days=7')
    const data = expectEnvelope(res.body).data as {
      totalDraws: number
      byRarity: { r2: number; r3: number; r4: number; r5: number }
      dau: number
      revenueNote: string
    }
    expect(data.totalDraws).toBe(10)
    expect(data.byRarity.r2 + data.byRarity.r3 + data.byRarity.r4 + data.byRarity.r5).toBe(10)
    expect(data.dau).toBe(1)
    expect(data.revenueNote).toBeTruthy()
  })

  it('B15 实时：有真实请求后 P99 有值（不是编造的数字）', async () => {
    const res = await admin('/admin/v1/dashboard/realtime')
    const data = expectEnvelope(res.body).data as {
      windowSec: number
      requests: number
      p99Ms: number | null
      note: string
    }
    expect(data.windowSec).toBe(60)
    expect(data.requests).toBeGreaterThan(0)
    expect(data.p99Ms).not.toBeNull()
    expect(data.note).toBeTruthy()
  })
})

describe('B16 审计日志 / B17 RBAC', () => {
  it('写操作会被记录进审计日志', async () => {
    await ctx
      .http()
      .post('/admin/v1/pools')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'pool_audit_test', name: '审计测试', type: 1, pityGroup: 'g_a' })

    const res = await admin('/admin/v1/audit-logs?targetType=card_pool')
    const data = expectEnvelope(res.body).data as { list: Array<{ action: string; operator: string }> }
    expect(data.list.length).toBeGreaterThan(0)
    expect(data.list[0]!.operator).toBe('admin')
  })

  it('B17 新增账号并可用新口令登录', async () => {
    const created = await ctx
      .http()
      .post('/admin/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ username: 'qa_user', password: 'qa123456', role: 'auditor', nickname: 'QA' })
    expect(expectEnvelope(created.body).code).toBe(ERROR_CODE.OK)

    const newToken = await login('qa_user', 'qa123456')
    expect(newToken).toBeTruthy()

    // 审计角色只有读权限，不能建卡池
    const denied = await ctx
      .http()
      .post('/admin/v1/pools')
      .set('Authorization', `Bearer ${newToken}`)
      .send({ code: 'pool_denied', name: 'x', type: 1, pityGroup: 'g' })
    expect(denied.status).toBe(403)
  })

  it('B17 内置角色不可改 → 40004', async () => {
    const res = await ctx
      .http()
      .post('/admin/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'super_admin', name: '改名', permissions: ['pool:read'] })
    expect(expectEnvelope(res.body).code).toBe(ERROR_CODE.RULE_IMMUTABLE)
  })

  it('B17 未知权限点 → 40002；自定义角色可建成并授权', async () => {
    const bad = await ctx
      .http()
      .post('/admin/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'custom_a', name: '自定义', permissions: ['nope:read'] })
    expect(expectEnvelope(bad.body).code).toBe(ERROR_CODE.PARAM_INVALID)

    const ok = await ctx
      .http()
      .post('/admin/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'custom_b', name: '自定义B', permissions: ['pool:read', 'dashboard:read'] })
    expect(expectEnvelope(ok.body).code).toBe(ERROR_CODE.OK)

    const roles = await admin('/admin/v1/roles')
    const data = expectEnvelope(roles.body).data as { list: Array<{ role: string }> }
    expect(data.list.some((row) => row.role === 'custom_b')).toBe(true)
  })
})

describe('包络一致性', () => {
  it('后台所有响应都带 code/message/data/traceId/serverTime', async () => {
    const paths = [
      '/admin/v1/pools',
      '/admin/v1/cards',
      '/admin/v1/guarantee-rules',
      '/admin/v1/stocks',
      '/admin/v1/dashboard/overview',
      '/admin/v1/dashboard/realtime',
      '/admin/v1/audit-logs',
      '/admin/v1/users',
      '/admin/v1/roles',
      '/admin/v1/draw/records',
    ]
    for (const path of paths) {
      const res = await admin(path)
      const envelope = expectEnvelope(res.body)
      expect(envelope.code, path).toBe(ERROR_CODE.OK)
      expect(z.number().int().safeParse(envelope.serverTime).success, path).toBe(true)
    }
  })
})
