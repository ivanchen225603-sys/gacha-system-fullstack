/**
 * JWT 密钥环（kid + 轮换）与启动期配置自检（fail fast）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { APP_CONFIG, assertRuntimeConfig } from '../src/config.js'
import { parseKeyring, setKeyring, signJwt, verifyJwt } from '../src/infra/jwt.js'

afterEach(() => setKeyring(null))

describe('JWT 密钥环', () => {
  it('header 带 kid，按 kid 验签', () => {
    const ring = parseKeyring({ jwtKeys: 'k2:secret-two,k1:secret-one' })
    expect(ring.activeKid).toBe('k2')
    const { token } = signJwt({ sub: 'u1', typ: 'access' }, 60, ring)
    const header = JSON.parse(Buffer.from(token.split('.')[0]!, 'base64url').toString('utf8'))
    expect(header.kid).toBe('k2')
    expect(verifyJwt(token, 'access', ring).sub).toBe('u1')
  })

  it('轮换：旧 kid 签的 token 在新密钥环（保留旧钥）下仍可验；删掉旧钥后被拒', () => {
    const before = parseKeyring({ jwtKeys: 'k1:secret-one' })
    const { token } = signJwt({ sub: 'u1', typ: 'refresh' }, 60, before)

    const rotating = parseKeyring({ jwtKeys: 'k2:secret-two,k1:secret-one', jwtActiveKid: 'k2' })
    expect(verifyJwt(token, 'refresh', rotating).sub).toBe('u1')
    const fresh = signJwt({ sub: 'u1', typ: 'access' }, 60, rotating).token
    expect(verifyJwt(fresh, 'access', rotating).sub).toBe('u1')

    const after = parseKeyring({ jwtKeys: 'k2:secret-two' })
    expect(() => verifyJwt(token, 'refresh', after)).toThrow()
    // 新 token 用旧环（只有 k1）验：未知 kid 拒绝
    expect(() => verifyJwt(fresh, 'access', before)).toThrow()
  })

  it('同 kid 不同 secret（伪造）被拒；typ 不符被拒', () => {
    const real = parseKeyring({ jwtKeys: 'k1:real' })
    const fake = parseKeyring({ jwtKeys: 'k1:fake' })
    const forged = signJwt({ sub: 'u1', typ: 'access' }, 60, fake).token
    expect(() => verifyJwt(forged, 'access', real)).toThrow()
    const refresh = signJwt({ sub: 'u1', typ: 'refresh' }, 60, real).token
    expect(() => verifyJwt(refresh, 'access', real)).toThrow()
  })

  it('只配 JWT_SECRET 等价于单钥 k1；JWT_ACTIVE_KID 不存在时报错', () => {
    expect(parseKeyring({ jwtSecret: 'x'.repeat(32) }).activeKid).toBe('k1')
    expect(() => parseKeyring({ jwtKeys: 'k1:a', jwtActiveKid: 'k9' })).toThrow(/JWT_ACTIVE_KID/)
    expect(() => parseKeyring({ jwtKeys: 'broken' })).toThrow(/kid:secret/)
  })
})

describe('启动期配置自检', () => {
  const base = { ...APP_CONFIG, storeDriver: 'pg' as const, databaseUrl: 'postgres://x', rateLimit: 'redis' as const, redisUrl: 'redis://x' }

  it('production 缺 JWT 密钥 → 启动失败', () => {
    expect(() => assertRuntimeConfig({ ...base, nodeEnv: 'production', jwtKeys: '', jwtSecret: '' })).toThrow(/JWT_KEYS/)
  })

  it('production 密钥过短 → 启动失败', () => {
    expect(() => assertRuntimeConfig({ ...base, nodeEnv: 'production', jwtKeys: '', jwtSecret: 'short' })).toThrow(/过短/)
  })

  it('production 用内存仓储 → 启动失败', () => {
    expect(() =>
      assertRuntimeConfig({ ...base, nodeEnv: 'production', jwtSecret: 'x'.repeat(40), storeDriver: 'memory' }),
    ).toThrow(/STORE_DRIVER=memory/)
  })

  it('production 配置齐全 → 通过；development 缺密钥只告警', () => {
    expect(assertRuntimeConfig({ ...base, nodeEnv: 'production', jwtKeys: 'k1:' + 'x'.repeat(40), jwtSecret: '' })).toEqual([])
    const warnings = assertRuntimeConfig({ ...base, nodeEnv: 'development', jwtKeys: '', jwtSecret: '' })
    expect(warnings.join()).toMatch(/开发默认密钥/)
  })

  it('pg 驱动缺 DATABASE_URL → 启动失败', () => {
    expect(() => assertRuntimeConfig({ ...base, nodeEnv: 'development', databaseUrl: '' })).toThrow(/DATABASE_URL/)
  })
})
