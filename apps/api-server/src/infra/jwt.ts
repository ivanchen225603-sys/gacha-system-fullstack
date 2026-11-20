/**
 * JWT 签发/校验（HS256，01 §5.5）。
 *
 * 为什么手写而不用 `jsonwebtoken`：
 *   只需要 HS256 一种算法 + 三个字段，`node:crypto` 的 HMAC 足够，
 *   少一个依赖就少一处供应链与伞形包风险（本项目已经依赖 Nest 全家桶）。
 *
 * 安全要点（写死在这里，不要在别处重复实现）：
 *  - `typ` 区分 access / refresh，refresh **不能**当 access 用；
 *  - 校验必须比对 `exp`，且用 `timingSafeEqual` 比签名，避免时序侧信道；
 *  - `jti` 用于登出黑名单（会话表），吊销粒度到单个 token；
 *  - **密钥环 + kid**：header 带 `kid`，验签按 kid 选钥。轮换步骤：
 *      1. `JWT_KEYS=k2:new,k1:old JWT_ACTIVE_KID=k2` 滚动发布 —— 新 token 用 k2 签，旧 token 仍可验；
 *      2. 等最长的 refresh 有效期（默认 7 天）过去后，从 `JWT_KEYS` 删掉 k1。
 *    未知 kid 一律拒绝；无 kid 的历史 token 只用 active 钥验（不做"挨个试"，避免降级攻击面）。
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { ERROR_CODE } from '@aichar/shared/schema'
import { AppError } from '../common/errors.js'
import { APP_CONFIG, DEV_JWT_SECRET } from '../config.js'

export interface JwtPayload {
  /** userId */
  sub: string
  /** token 唯一 id（黑名单用） */
  jti: string
  typ: 'access' | 'refresh'
  platform?: string
  iat: number
  exp: number
}

export interface JwtKeyring {
  activeKid: string
  keys: Map<string, string>
}

/**
 * 解析密钥环：`JWT_KEYS="k2:secret2,k1:secret1"`（第一个为默认 active），
 * 或仅 `JWT_SECRET`（kid 固定为 `k1`），都没有时退回开发默认密钥（启动自检会拦非开发环境）。
 */
export function parseKeyring(
  input: { jwtKeys?: string; jwtActiveKid?: string; jwtSecret?: string } = APP_CONFIG,
): JwtKeyring {
  const keys = new Map<string, string>()
  for (const part of (input.jwtKeys ?? '').split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const idx = trimmed.indexOf(':')
    if (idx <= 0 || idx === trimmed.length - 1) {
      throw new Error(`[config] JWT_KEYS 条目格式应为 kid:secret，收到 "${trimmed.slice(0, 8)}…"`)
    }
    keys.set(trimmed.slice(0, idx), trimmed.slice(idx + 1))
  }
  if (keys.size === 0) keys.set('k1', input.jwtSecret || DEV_JWT_SECRET)
  const activeKid = input.jwtActiveKid || [...keys.keys()][0]!
  if (!keys.has(activeKid)) throw new Error(`[config] JWT_ACTIVE_KID=${activeKid} 不在 JWT_KEYS 中`)
  return { activeKid, keys }
}

let defaultKeyring: JwtKeyring | null = null

/** 进程级密钥环（懒加载；测试可用 `setKeyring` 注入） */
export function keyring(): JwtKeyring {
  if (!defaultKeyring) defaultKeyring = parseKeyring()
  return defaultKeyring
}

export function setKeyring(next: JwtKeyring | null): void {
  defaultKeyring = next
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

function signRaw(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url')
}

export function signJwt(
  payload: Omit<JwtPayload, 'iat' | 'exp' | 'jti'> & { jti?: string },
  ttlSec: number,
  ring: JwtKeyring = keyring(),
): { token: string; payload: JwtPayload } {
  const now = Math.floor(Date.now() / 1000)
  const full: JwtPayload = {
    ...payload,
    jti: payload.jti ?? randomUUID().replace(/-/g, ''),
    iat: now,
    exp: now + ttlSec,
  }
  const secret = ring.keys.get(ring.activeKid)!
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: ring.activeKid }))
  const body = b64url(JSON.stringify(full))
  const signature = signRaw(`${header}.${body}`, secret)
  return { token: `${header}.${body}.${signature}`, payload: full }
}

export function verifyJwt(
  token: string,
  expected: JwtPayload['typ'],
  ring: JwtKeyring = keyring(),
): JwtPayload {
  const parts = token.split('.')
  if (parts.length !== 3) throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态无效')
  const [header, body, signature] = parts as [string, string, string]

  let kid = ring.activeKid
  try {
    const parsed = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: string; kid?: string }
    if (parsed.alg !== 'HS256') throw new Error('alg')
    if (parsed.kid !== undefined) kid = String(parsed.kid)
  } catch {
    throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态无效')
  }
  const secret = ring.keys.get(kid)
  if (!secret) throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态无效（密钥已轮换）')

  const expectedSig = signRaw(`${header}.${body}`, secret)
  const a = Buffer.from(signature)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态无效')
  }

  let payload: JwtPayload
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as JwtPayload
  } catch {
    throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态无效')
  }

  if (payload.typ !== expected) throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态类型不符')
  if (payload.exp * 1000 <= Date.now()) throw new AppError(ERROR_CODE.TOKEN_EXPIRED, '登录已过期')

  return payload
}

/** 不抛异常的校验（中间件里"尽力识别用户"用） */
export function tryVerifyJwt(token: string, expected: JwtPayload['typ']): JwtPayload | null {
  try {
    return verifyJwt(token, expected)
  } catch {
    return null
  }
}
