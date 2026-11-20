/**
 * 限流（令牌桶）：算法单测 + 真 HTTP 429 + （可选）真实 Redis。
 *
 * Redis 用例需要 `TEST_REDIS_URL`（例：redis://127.0.0.1:6379/15），未配置则跳过。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Redis } from 'ioredis'
import { ERROR_CODE } from '@aichar/shared/schema'
import {
  MemoryRateLimiter,
  RedisRateLimiter,
  parseRules,
  type BucketHit,
  type RateRule,
} from '../src/common/rate-limit.js'
import { currentPoolVersion, createTestApp, type TestContext } from './harness.js'
import { DEMO_PHONE } from '../src/infra/seed.js'

const rule = (capacity: number, windowSec: number, name = 'r'): RateRule => ({ name, capacity, windowSec })

describe('令牌桶算法（内存实现）', () => {
  it('容量内放行，超出拒绝，并给出 retryAfter', async () => {
    let now = 1_000_000
    const limiter = new MemoryRateLimiter(() => now)
    const hit: BucketHit[] = [{ key: 'u1', rule: rule(3, 1) }]
    for (let i = 0; i < 3; i += 1) expect((await limiter.take(hit)).allowed).toBe(true)
    const rejected = await limiter.take(hit)
    expect(rejected.allowed).toBe(false)
    expect(rejected.rule).toBe('r')
    expect(rejected.retryAfterMs).toBeGreaterThan(0)
    expect(rejected.retryAfterMs).toBeLessThanOrEqual(334)
    // 回填：1/3 秒补 1 个令牌
    now += 334
    expect((await limiter.take(hit)).allowed).toBe(true)
    expect((await limiter.take(hit)).allowed).toBe(false)
  })

  it('多桶"全有才扣"：一个桶不够时其它桶不被扣减', async () => {
    const now = 0
    const limiter = new MemoryRateLimiter(() => now)
    const tight = { key: 'tight', rule: rule(1, 60, 'tight') }
    const loose = { key: 'loose', rule: rule(2, 60, 'loose') }
    expect((await limiter.take([tight, loose])).allowed).toBe(true) // loose 剩 1
    const res = await limiter.take([tight, loose])
    expect(res.allowed).toBe(false)
    expect(res.rule).toBe('tight')
    // loose 仍剩 1（上一次被拒没有扣）
    expect((await limiter.take([loose])).allowed).toBe(true)
    expect((await limiter.take([loose])).allowed).toBe(false)
  })

  it('不同主体互不影响', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    expect((await limiter.take([{ key: 'a', rule: rule(1, 60) }])).allowed).toBe(true)
    expect((await limiter.take([{ key: 'b', rule: rule(1, 60) }])).allowed).toBe(true)
    expect((await limiter.take([{ key: 'a', rule: rule(1, 60) }])).allowed).toBe(false)
  })

  it('RATE_LIMIT_RULES 覆盖解析', () => {
    const rules = parseRules('draw_user=5/2, login_ip=1/60, bogus')
    expect(rules.draw_user).toEqual({ name: 'draw_user', capacity: 5, windowSec: 2 })
    expect(rules.login_ip?.capacity).toBe(1)
    expect(rules.user_all?.capacity).toBeGreaterThan(0)
  })
})

describe('HTTP：抽卡接口按用户限流 → 429 + 10002', () => {
  let ctx: TestContext
  let token: string

  beforeAll(async () => {
    ctx = await createTestApp({
      rateLimit: 'memory',
      rules: parseRules('draw_user=2/60,draw_user_min=100/60,login_ip=100/60,login_phone=100/60'),
    })
    token = await ctx.token()
  })

  afterAll(async () => {
    await ctx.app.close()
  })

  it('同一用户第 3 次抽卡被拒，带 Retry-After 与统一包络；其它接口不受影响', async () => {
    const draw = async (i: number) =>
      ctx
        .http()
        .post('/api/v1/draw/execute')
        .set('Authorization', `Bearer ${token}`)
        .send({ expectedPoolVersion: await currentPoolVersion(ctx, 'pool_perm'), poolId: 'pool_perm', times: 1, requestId: `rl-req-000${i}` })
    const first = await draw(1)
    const second = await draw(2)
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    const third = await draw(3)
    expect(third.status).toBe(429)
    expect(third.body.code).toBe(ERROR_CODE.TOO_FREQUENT)
    expect(typeof third.body.traceId).toBe('string')
    expect(Number(third.headers['retry-after'])).toBeGreaterThanOrEqual(1)
    expect(third.headers['x-ratelimit-rule']).toBe('draw_user')

    const wallet = await ctx.http().get('/api/v1/user/wallet').set('Authorization', `Bearer ${token}`)
    expect(wallet.status).toBe(200)
    expect(wallet.body.code).toBe(0)
  })

  it('登录按 IP 限流', async () => {
    const strict = await createTestApp({ rateLimit: 'memory', rules: parseRules('login_ip=2/60') })
    try {
      const login = () =>
        strict.http().post('/api/v1/auth/login').send({ type: 'sms', phone: DEMO_PHONE, code: '123456' })
      expect((await login()).status).toBe(200)
      expect((await login()).status).toBe(200)
      const third = await login()
      expect(third.status).toBe(429)
      expect(third.body.code).toBe(ERROR_CODE.TOO_FREQUENT)
    } finally {
      await strict.app.close()
    }
  })
})

const redisUrl = process.env.TEST_REDIS_URL ?? ''

describe.skipIf(!redisUrl)('Redis 令牌桶（Lua 原子脚本，多副本共享计数）', () => {
  let redis: Redis
  const prefix = `aichar-test:${process.pid}:`

  beforeAll(() => {
    redis = new Redis(redisUrl)
  })

  afterAll(async () => {
    const keys = await redis.keys(`${prefix}*`)
    if (keys.length) await redis.del(...keys)
    await redis.quit()
  })

  it('两个限流器实例（模拟两个副本）共享同一个桶，并发下不超发', async () => {
    const l1 = new RedisRateLimiter(redis, prefix)
    const l2 = new RedisRateLimiter(new Redis(redisUrl), prefix)
    const hit: BucketHit[] = [{ key: 'draw_user:u1', rule: rule(5, 60, 'draw_user') }]
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? l1 : l2).take(hit)))
    expect(results.filter((r) => r.allowed).length).toBe(5)
    const denied = results.find((r) => !r.allowed)!
    expect(denied.rule).toBe('draw_user')
    expect(denied.retryAfterMs).toBeGreaterThan(0)
    await l2.close()
  })

  it('多桶全有才扣（Lua 内原子判断）', async () => {
    const limiter = new RedisRateLimiter(redis, prefix)
    const tight = { key: 'm:tight', rule: rule(1, 60, 'tight') }
    const loose = { key: 'm:loose', rule: rule(2, 60, 'loose') }
    expect((await limiter.take([tight, loose])).allowed).toBe(true)
    const res = await limiter.take([tight, loose])
    expect(res.allowed).toBe(false)
    expect(res.rule).toBe('tight')
    expect((await limiter.take([loose])).allowed).toBe(true)
    expect((await limiter.take([loose])).allowed).toBe(false)
  })

  it('Redis 不可达时 fail-open（放行），不把服务拖挂', async () => {
    const dead = new Redis('redis://127.0.0.1:1', { lazyConnect: true, maxRetriesPerRequest: 0, enableOfflineQueue: false })
    dead.on('error', () => undefined)
    const limiter = new RedisRateLimiter(dead, prefix)
    const res = await limiter.take([{ key: 'x', rule: rule(1, 60) }])
    expect(res.allowed).toBe(true)
    dead.disconnect()
  })
})
