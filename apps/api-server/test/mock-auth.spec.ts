/** 模拟身份验证不能因配置了生产 JWT/数据库就成为真实身份验证。 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ERROR_CODE } from '@aichar/shared/schema'
import { APP_CONFIG } from '../src/config.js'
import { createTestApp, resetState, type TestContext } from './harness.js'

describe('模拟登录环境边界', () => {
  let ctx: TestContext
  const originalEnv = APP_CONFIG.nodeEnv

  beforeAll(async () => { ctx = await createTestApp() })
  beforeEach(() => resetState(ctx))
  afterEach(() => { Object.assign(APP_CONFIG, { nodeEnv: originalEnv }) })
  afterAll(async () => {
    await ctx.app.close()
    await ctx.infra.close()
  })

  it.each(['development', 'test'])('%s 保留短信模拟，且不发送真实短信', async (nodeEnv) => {
    Object.assign(APP_CONFIG, { nodeEnv })
    const res = await ctx.http().post('/api/v1/auth/login')
      .send({ type: 'sms', phone: '19900000001', code: '123456' })
    expect(res.status).toBe(200)
    expect(res.body.code).toBe(0)
    expect(res.body.data.accessToken).toEqual(expect.any(String))
  })

  const requests = [
    { type: 'sms', phone: '19900000001', code: '1234' },
    { type: 'sms', phone: '19900000001', code: '123456' },
    { type: 'password', phone: '19900000001', password: 'anything' },
    { type: 'wechat', wxCode: 'arbitrary-wechat-code' },
  ]

  for (const nodeEnv of ['production', 'staging']) {
    it.each(requests)(`${nodeEnv} 拒绝 $type 模拟登录且不创建用户/会话/赠券`, async (body) => {
      Object.assign(APP_CONFIG, { nodeEnv })
      const store = ctx.store()
      const before = {
        users: store.users.size,
        sessions: store.sessions.size,
        wallets: store.wallets.size,
        ledger: store.ledger.length,
      }
      const res = await ctx.http().post('/api/v1/auth/login').send(body)
      expect(res.status).toBe(403)
      expect(res.body.code).toBe(ERROR_CODE.NO_PERMISSION)
      expect(res.body.message).toContain('模拟登录')
      expect(res.body.data?.accessToken).toBeUndefined()
      expect({
        users: store.users.size,
        sessions: store.sessions.size,
        wallets: store.wallets.size,
        ledger: store.ledger.length,
      }).toEqual(before)
    })
  }
})
