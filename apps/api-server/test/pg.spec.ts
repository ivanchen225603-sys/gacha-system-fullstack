/**
 * PostgreSQL 驱动集成测试（需要真实 PG；未配置 `TEST_DATABASE_URL` 时整组跳过）。
 *
 *   TEST_DATABASE_URL=postgres://aichar:***@127.0.0.1:5432/aichar_test pnpm --filter @aichar/api-server test
 *
 * ★ 会清空该库的 public schema —— 库名必须包含 `test`，否则拒绝执行。
 *
 * 用两个独立的 Nest 应用（各自的连接池、各自的进程内 UserLock）模拟两个副本：
 * 进程内锁互不可见，正确性只能来自 PG 事务 + advisory 锁，这正是要证明的东西。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { ERROR_CODE } from '@aichar/shared/schema'
import { currentPoolVersion, createTestApp, type TestContext } from './harness.js'

const url = process.env.TEST_DATABASE_URL ?? ''
const enabled = Boolean(url)
const POOL = 'pool_perm'

let a: TestContext
let b: TestContext
let admin: pg.Pool

async function login(ctx: TestContext, phone: string): Promise<{ token: string; userId: string }> {
  const res = await ctx.http().post('/api/v1/auth/login').send({ type: 'sms', phone, code: '123456' })
  expect(res.body.code).toBe(0)
  return { token: res.body.data.accessToken as string, userId: res.body.data.profile.userId as string }
}

async function draw(ctx: TestContext, token: string, body: Record<string, unknown>) {
  return ctx.http().post('/api/v1/draw/execute').set('Authorization', `Bearer ${token}`).send({ expectedPoolVersion: await currentPoolVersion(ctx, String(body.poolId)), ...body })
}

async function fund(userId: string, diamond: number): Promise<void> {
  await admin.query(
    `UPDATE user_wallet SET diamond = $2::bigint, ticket = 0, free_today = 0,
       data = data || jsonb_build_object('diamond', $2::bigint, 'ticket', 0, 'freeToday', 0)
     WHERE k = $1`,
    [userId, diamond],
  )
}

describe.skipIf(!enabled)('STORE_DRIVER=pg', () => {
  beforeAll(async () => {
    const dbName = new URL(url).pathname.slice(1)
    if (!dbName.includes('test')) throw new Error(`拒绝清空非测试库：${dbName}`)
    admin = new pg.Pool({ connectionString: url, max: 4 })
    await admin.query('DROP SCHEMA IF EXISTS public CASCADE')
    await admin.query('CREATE SCHEMA public')
    a = await createTestApp({ storeDriver: 'pg', databaseUrl: url })
    b = await createTestApp({ storeDriver: 'pg', databaseUrl: url })
  })

  afterAll(async () => {
    await a?.app.close()
    await b?.app.close()
    await a?.infra.close()
    await b?.infra.close()
    await admin?.end()
  })

  it('迁移 + 种子：演示账号与后台配置已落库，登录可用', async () => {
    const users = await admin.query("SELECT k FROM app_user WHERE k = 'u_10001'")
    expect(users.rowCount).toBe(1)
    const doc = await admin.query("SELECT revision FROM admin_state_doc WHERE id = 'main'")
    expect(doc.rowCount).toBe(1)
    const { token } = await login(a, '13800008888')
    const wallet = await a.http().get('/api/v1/user/wallet').set('Authorization', `Bearer ${token}`)
    expect(wallet.body.code).toBe(0)
    expect(wallet.body.data.diamond).toBe(1200)
  })

  it('新用户注册落库，另一个副本立即可见（同一个 token 两边都认）', async () => {
    const { token, userId } = await login(a, '13900000001')
    const profile = await b.http().get('/api/v1/user/profile').set('Authorization', `Bearer ${token}`)
    expect(profile.body.code).toBe(0)
    expect(profile.body.data.userId).toBe(userId)
  })

  it('两个副本并发抽同一账号：余额、流水链、保底计数、批次数严格一致', async () => {
    const { token, userId } = await login(a, '13900000002')
    await fund(userId, 160 * 30)
    const pityBefore = await admin.query('SELECT data FROM user_pity_state WHERE user_id = $1', [userId])
    const totalBefore = pityBefore.rows.reduce((sum, row) => sum + Number(row.data.totalDrawCount ?? 0), 0)

    // 40 次单抽并发打到两个副本（钱只够 30 次）：成功恰好 30 次，其余应是余额不足
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        draw(i % 2 === 0 ? a : b, token, { poolId: POOL, times: 1, requestId: `mp-${userId}-${i}`.padEnd(12, '0') }),
      ),
    )
    const ok = results.filter((res) => res.body.code === 0)
    // 余额耗尽时支付优先级（免费 > 券 > 钻）报最后一个不足项，30003/30004 都属"钱不够"
    const poor = results.filter((res) =>
      [ERROR_CODE.DIAMOND_NOT_ENOUGH, ERROR_CODE.TICKET_NOT_ENOUGH].includes(res.body.code),
    )
    expect(ok.length).toBe(30)
    expect(ok.length + poor.length).toBe(40)

    const wallet = await admin.query('SELECT diamond FROM user_wallet WHERE k = $1', [userId])
    expect(Number(wallet.rows[0].diamond)).toBe(0)

    // 流水链：按写入顺序逐笔校验 balance_after = 上一笔 + change（丢失更新会在这里断链）
    const ledger = await admin.query(
      'SELECT change_amount, balance_after FROM user_currency_log WHERE user_id = $1 AND currency = 1 ORDER BY ord',
      [userId],
    )
    expect(ledger.rowCount).toBe(30)
    let prev: number | null = null
    for (const row of ledger.rows) {
      if (prev !== null) expect(Number(row.balance_after)).toBe(prev + Number(row.change_amount))
      prev = Number(row.balance_after)
    }
    expect(prev).toBe(0)

    const batches = await admin.query('SELECT count(*)::int AS n FROM draw_batch WHERE user_id = $1', [userId])
    expect(batches.rows[0].n).toBe(30)
    const records = await admin.query(
      'SELECT rarity FROM draw_record WHERE user_id = $1 ORDER BY ord',
      [userId],
    )
    expect(records.rowCount).toBe(30)

    const pityAfter = await admin.query('SELECT data FROM user_pity_state WHERE user_id = $1', [userId])
    const totalAfter = pityAfter.rows.reduce((sum, row) => sum + Number(row.data.totalDrawCount ?? 0), 0)
    expect(totalAfter - totalBefore).toBe(30)

    const outbox = await admin.query("SELECT count(*)::int AS n FROM event_outbox WHERE payload->>'userId' = $1", [userId])
    expect(outbox.rows[0].n).toBe(30)
  })

  it('同一 requestId 同时打到两个副本：只结算一次，两边返回同一个 batchId', async () => {
    const { token, userId } = await login(b, '13900000003')
    await fund(userId, 160 * 5)
    const body = { poolId: POOL, times: 1, requestId: `idem-${userId}`.padEnd(12, '0') }
    const [r1, r2, r3] = await Promise.all([draw(a, token, body), draw(b, token, body), draw(a, token, body)])
    expect(r1.body.code).toBe(0)
    expect(r2.body.data.batchId).toBe(r1.body.data.batchId)
    expect(r3.body.data.batchId).toBe(r1.body.data.batchId)
    const wallet = await admin.query('SELECT diamond FROM user_wallet WHERE k = $1', [userId])
    expect(Number(wallet.rows[0].diamond)).toBe(160 * 4)
  })

  it('后台审计日志落库：重启（新实例）后仍可查到', async () => {
    const res = await a.http().post('/admin/v1/auth/login').send({ username: 'admin', password: 'admin123' })
    expect(res.body.code).toBe(0)
    const fresh = await createTestApp({ storeDriver: 'pg', databaseUrl: url })
    try {
      const logs = await fresh
        .http()
        .get('/admin/v1/audit-logs')
        .set('Authorization', `Bearer ${res.body.data.accessToken}`)
      expect(logs.body.code).toBe(0)
      const list = (logs.body.data.list ?? logs.body.data) as Array<{ action: string }>
      expect(list.some((row) => row.action === 'login')).toBe(true)
    } finally {
      await fresh.app.close()
      await fresh.infra.close()
    }
    const rows = await admin.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'login'")
    expect(rows.rows[0].n).toBeGreaterThanOrEqual(1)
    await expect(admin.query('DELETE FROM audit_log')).rejects.toThrow(/append-only/)
  })
})
