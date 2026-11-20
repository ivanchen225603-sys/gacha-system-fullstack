/** Destructive integration test: isolated TEST_DATABASE_URL only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { ERROR_CODE } from '@aichar/shared/schema'
import { currentPoolVersion, createTestApp, type TestContext } from './harness.js'
const url = process.env.TEST_DATABASE_URL ?? ''
let a: TestContext
let b: TestContext
let db: pg.Pool

describe.skipIf(!url)('发布配置 PostgreSQL 跨实例与重启', () => {
  beforeAll(async () => {
    if (!new URL(url).pathname.includes('test')) throw new Error('仅允许隔离测试库')
    db = new pg.Pool({ connectionString: url })
    await db.query('DROP SCHEMA IF EXISTS public CASCADE')
    await db.query('CREATE SCHEMA public')
    a = await createTestApp({ storeDriver: 'pg', databaseUrl: url })
    b = await createTestApp({ storeDriver: 'pg', databaseUrl: url })
  })
  afterAll(async () => {
    await a?.app.close(); await a?.infra.close()
    await b?.app.close(); await b?.infra.close()
    await db?.end()
  })

  it('发布单价跨实例生效、重启保持；下线拒绝新抽且不扣款，旧请求仍按原版本回放', async () => {
    const adminToken = (await a.http().post('/admin/v1/auth/login').send({ username: 'admin', password: 'admin123' })).body.data.accessToken
    const auth = `Bearer ${adminToken}`
    const token = await a.token()
    const poolId = 'pool_perm'
    const getPool = async () => (await a.http().get(`/admin/v1/pools/${poolId}`).set('Authorization', auth)).body.data
    const publish = async (action: string) => {
      const pool = await getPool()
      const res = await a.http().post(`/admin/v1/pools/${poolId}/publish`).set('Authorization', auth)
        .send({ version: pool.version, action, reason: 'PG closure regression' })
      expect(res.body.code).toBe(0)
      return res.body.data
    }
    await publish('DRAFT')
    const pool = await getPool()
    const edited = await a.http().put(`/admin/v1/pools/${poolId}`).set('Authorization', auth)
      .send({ version: pool.version, costSingle: 31, costTen: 310 })
    expect(edited.body.code).toBe(0)
    const published = await publish('ONLINE')
    const detail = (await b.http().get(`/api/v1/pools/${poolId}`)).body.data
    expect(detail).toMatchObject({ costSingle: 31, poolVersion: published.version })
    const draw = async (requestId: string) => b.http().post('/api/v1/draw/execute').set('Authorization', `Bearer ${token}`)
      .send({ poolId, times: 1, expectPayType: 3, requestId, expectedPoolVersion: await currentPoolVersion(b, poolId) })
    const walletBeforeUnquoted = await db.query("SELECT data FROM user_wallet WHERE user_id = 'u_10001'")
    const pityBeforeUnquoted = await db.query("SELECT data FROM user_pity_state WHERE user_id = 'u_10001'")
    const unquoted = await b.http().post('/api/v1/draw/execute').set('Authorization', `Bearer ${token}`)
      .send({ poolId, times: 1, expectPayType: 3, requestId: 'pg-unquoted-new' })
    expect(unquoted.body.code).toBe(ERROR_CODE.CONFIG_INVALID)
    expect((await db.query("SELECT data FROM user_wallet WHERE user_id = 'u_10001'")).rows).toEqual(walletBeforeUnquoted.rows)
    expect((await db.query("SELECT data FROM user_pity_state WHERE user_id = 'u_10001'")).rows).toEqual(pityBeforeUnquoted.rows)
    expect((await db.query("SELECT count(*)::int AS n FROM draw_record WHERE user_id = 'u_10001'")).rows[0].n).toBe(0)
    expect((await db.query("SELECT count(*)::int AS n FROM event_outbox")).rows[0].n).toBe(0)
    const settled = await draw('pg-published-request')
    expect(settled.body.code).toBe(0)
    expect(settled.body.data).toMatchObject({ costAmount: 31, poolVersion: published.version, ruleVersion: detail.ruleVersion })
    await b.app.close(); await b.infra.close()
    b = await createTestApp({ storeDriver: 'pg', databaseUrl: url })
    expect((await b.http().get(`/api/v1/pools/${poolId}`)).body.data.costSingle).toBe(31)
    expect((await draw('pg-published-request')).body.data).toEqual(settled.body.data)
    await publish('OFFLINE')
    const before = await db.query("SELECT data FROM user_wallet WHERE user_id = 'u_10001'")
    expect((await draw('pg-offline-new')).body.code).toBe(ERROR_CODE.POOL_OFFLINE)
    const legacyReplay = await b.http().post('/api/v1/draw/execute').set('Authorization', `Bearer ${token}`)
      .send({ poolId, times: 1, expectPayType: 3, requestId: 'pg-published-request' })
    expect(legacyReplay.body.data).toEqual(settled.body.data)
    const after = await db.query("SELECT data FROM user_wallet WHERE user_id = 'u_10001'")
    expect(after.rows).toEqual(before.rows)
    const records = await db.query("SELECT data FROM draw_record WHERE user_id = 'u_10001'")
    expect(records.rows).toHaveLength(1)
    expect(records.rows[0].data).toMatchObject({ poolVersion: published.version, ruleVersion: detail.ruleVersion })
    const batch = await db.query("SELECT data FROM draw_batch WHERE user_id = 'u_10001'")
    expect(batch.rows[0].data.configSnapshot.pool.costSingle).toBe(31)
    const replay = await b.http().get(`/admin/v1/draw/records/${records.rows[0].data.recordId}/replay`).set('Authorization', auth)
    expect(replay.body.data).toMatchObject({ consistent: true, configurationSource: 'recorded-snapshot' })
  })
})
