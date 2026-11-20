/**
 * 限流（01 §5.1：429 + `ERROR_CODE.TOO_FREQUENT`）。
 *
 * 算法：**令牌桶**（容量 = 突发上限，按 容量/窗口 匀速回填）。比固定窗口平滑，
 * 不会出现"窗口边界瞬间翻倍"；比滑动日志省内存（每个桶只有 tk/ts 两个字段）。
 *
 * 一次请求可能同时命中多个桶（按 IP、按用户、按接口），**全部有余量才一起扣**：
 * Redis 版用一段 Lua 原子完成"全部检查 → 全部扣减"，多副本共享同一份计数；
 * 内存版是同一逻辑的进程内实现（测试 / 无 Redis 的本地开发）。
 *
 * Redis 不可用时 **fail-open**（放行并告警）：限流是防刷手段，抽卡的资金正确性由
 * PG 事务 + 用户锁保证，不依赖限流；为限流把整个服务拖挂得不偿失。
 */
import type { NextFunction, Request, Response } from 'express'
import { Logger } from '@nestjs/common'
import { ERROR_CODE } from '@aichar/shared/schema'
import { APP_CONFIG } from '../config.js'
import { tryVerifyJwt } from '../infra/jwt.js'
import { METRICS, isMetricsPath } from '../infra/metrics.js'
import { phoneOfLoginBody } from '../modules/auth/phone.js'
import { fail } from './envelope.js'
import type { TracedRequest } from './trace.middleware.js'

export interface RateRule {
  name: string
  /** 桶容量（允许的突发请求数） */
  capacity: number
  /** 回填一满桶所需秒数（即"每 windowSec 秒 capacity 次"） */
  windowSec: number
}

export interface BucketHit {
  key: string
  rule: RateRule
}

export interface TakeResult {
  allowed: boolean
  /** 被拒时：最快多久后可重试（毫秒） */
  retryAfterMs: number
  /** 拒绝原因（命中的第一条规则名） */
  rule?: string
}

export interface RateLimiter {
  take(hits: BucketHit[]): Promise<TakeResult>
  close?(): Promise<void>
}

/** 默认规则：`RATE_LIMIT_RULES="draw_user=5/1,..."` 可逐条覆盖 */
export const DEFAULT_RULES: Record<string, RateRule> = {
  /** 单 IP 全部接口：10 次/秒的持续速率，允许 600 突发 */
  ip_all: { name: 'ip_all', capacity: 600, windowSec: 60 },
  /** 单用户全部接口 */
  user_all: { name: 'user_all', capacity: 300, windowSec: 60 },
  /** 抽卡：单用户 1 秒内最多 3 次（连点/脚本），且每分钟最多 40 次 */
  draw_user: { name: 'draw_user', capacity: 3, windowSec: 1 },
  draw_user_min: { name: 'draw_user_min', capacity: 40, windowSec: 60 },
  /** 抽卡：单 IP（多号同 IP 刷） */
  draw_ip: { name: 'draw_ip', capacity: 120, windowSec: 60 },
  /** 写接口（分解/兑换/领奖/实名）：单用户 */
  write_user: { name: 'write_user', capacity: 10, windowSec: 1 },
  /** 登录：单 IP 每分钟 30 次、单手机号每分钟 10 次（撞库/短信轰炸） */
  login_ip: { name: 'login_ip', capacity: 30, windowSec: 60 },
  login_phone: { name: 'login_phone', capacity: 10, windowSec: 60 },
  /** 后台登录：单 IP 每分钟 10 次 */
  admin_login_ip: { name: 'admin_login_ip', capacity: 10, windowSec: 60 },
}

export function parseRules(override: string, base: Record<string, RateRule> = DEFAULT_RULES): Record<string, RateRule> {
  const rules: Record<string, RateRule> = {}
  for (const [name, rule] of Object.entries(base)) rules[name] = { ...rule }
  for (const part of override.split(',')) {
    const matched = /^\s*([a-z_]+)\s*=\s*(\d+)\s*\/\s*(\d+(?:\.\d+)?)\s*$/.exec(part)
    if (!matched) continue
    const [, name, capacity, windowSec] = matched as unknown as [string, string, string, string]
    rules[name] = { name, capacity: Number(capacity), windowSec: Number(windowSec) }
  }
  return rules
}

// -----------------------------------------------------------------------------
// 内存实现
// -----------------------------------------------------------------------------

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  async take(hits: BucketHit[]): Promise<TakeResult> {
    const at = this.now()
    const states = hits.map(({ key, rule }) => {
      const rate = rule.capacity / (rule.windowSec * 1000)
      const bucket = this.buckets.get(key)
      const tokens = bucket ? Math.min(rule.capacity, bucket.tokens + (at - bucket.at) * rate) : rule.capacity
      return { key, rule, rate, tokens }
    })
    let retryAfterMs = 0
    let rejected: string | undefined
    for (const state of states) {
      if (state.tokens < 1) {
        const wait = Math.ceil((1 - state.tokens) / state.rate)
        if (wait > retryAfterMs) retryAfterMs = wait
        rejected ??= state.rule.name
      }
    }
    const allowed = rejected === undefined
    for (const state of states) {
      this.buckets.set(state.key, { tokens: allowed ? state.tokens - 1 : state.tokens, at })
    }
    if (this.buckets.size > 100_000) this.gc(at)
    return { allowed, retryAfterMs, rule: rejected }
  }

  private gc(at: number): void {
    for (const [key, bucket] of this.buckets) if (at - bucket.at > 3_600_000) this.buckets.delete(key)
  }
}

// -----------------------------------------------------------------------------
// Redis 实现
// -----------------------------------------------------------------------------

/**
 * KEYS = 各桶 key；ARGV = [cap1, ratePerMs1, cap2, ratePerMs2, ...]
 * 返回 {allowed(1/0), retryAfterMs, 首个被拒桶的下标(1 起，0 = 无)}
 *
 * 用服务端 `TIME` 取时间（多副本时钟不一致也不影响）；Redis 5 需先 `replicate_commands()`
 * 才能在非确定性命令后写入（Redis ≥7 已默认，调用是无害的）。
 */
export const TOKEN_BUCKET_LUA = `
if redis.replicate_commands then redis.replicate_commands() end
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local n = #KEYS
local tokens = {}
local allowed = 1
local retry = 0
local first = 0
for i = 1, n do
  local cap = tonumber(ARGV[(i - 1) * 2 + 1])
  local rate = tonumber(ARGV[(i - 1) * 2 + 2])
  local h = redis.call('HMGET', KEYS[i], 'tk', 'ts')
  local tk = tonumber(h[1])
  local ts = tonumber(h[2])
  if tk == nil or ts == nil then
    tk = cap
    ts = now
  end
  tk = math.min(cap, tk + math.max(0, now - ts) * rate)
  tokens[i] = tk
  if tk < 1 then
    allowed = 0
    local w = math.ceil((1 - tk) / rate)
    if w > retry then retry = w end
    if first == 0 then first = i end
  end
end
for i = 1, n do
  local cap = tonumber(ARGV[(i - 1) * 2 + 1])
  local rate = tonumber(ARGV[(i - 1) * 2 + 2])
  local tk = tokens[i]
  if allowed == 1 then tk = tk - 1 end
  redis.call('HSET', KEYS[i], 'tk', tostring(tk), 'ts', tostring(now))
  redis.call('PEXPIRE', KEYS[i], math.ceil(cap / rate) + 1000)
end
return {allowed, retry, first}
`

/** 只依赖 ioredis 的 `eval`，便于测试替身 */
export interface RedisEvalClient {
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>
  quit?(): Promise<unknown>
}

export class RedisRateLimiter implements RateLimiter {
  private readonly logger = new Logger('RateLimit')
  private lastWarnAt = 0

  constructor(
    private readonly redis: RedisEvalClient,
    private readonly prefix = APP_CONFIG.redisPrefix,
  ) {}

  async take(hits: BucketHit[]): Promise<TakeResult> {
    if (hits.length === 0) return { allowed: true, retryAfterMs: 0 }
    const keys = hits.map((hit) => `${this.prefix}rl:${hit.key}`)
    const args = hits.flatMap((hit) => [hit.rule.capacity, hit.rule.capacity / (hit.rule.windowSec * 1000)])
    try {
      const reply = (await this.redis.eval(TOKEN_BUCKET_LUA, keys.length, ...keys, ...args)) as [number, number, number]
      const allowed = Number(reply[0]) === 1
      const first = Number(reply[2])
      return {
        allowed,
        retryAfterMs: Number(reply[1]) || 0,
        rule: allowed || first === 0 ? undefined : hits[first - 1]?.rule.name,
      }
    } catch (error) {
      const at = Date.now()
      if (at - this.lastWarnAt > 10_000) {
        this.lastWarnAt = at
        this.logger.warn(`Redis 限流不可用，临时放行（fail-open）：${(error as Error).message}`)
      }
      return { allowed: true, retryAfterMs: 0 }
    }
  }

  async close(): Promise<void> {
    await this.redis.quit?.()
  }
}

// -----------------------------------------------------------------------------
// 中间件
// -----------------------------------------------------------------------------

const WRITE_PATHS = [
  /^\/api\/v1\/cards\/convert$/,
  /^\/api\/v1\/shop\/redeem$/,
  /^\/api\/v1\/tasks\/[^/]+\/claim$/,
  /^\/api\/v1\/compliance\/realname$/,
]

function clientIp(req: Request): string {
  if (APP_CONFIG.trustProxy) {
    const forwarded = req.headers['x-forwarded-for']
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
    if (first) return first
  }
  return req.socket.remoteAddress ?? 'unknown'
}

function userOf(req: Request): string | null {
  const header = req.headers.authorization
  if (!header) return null
  const [scheme, token] = header.split(' ')
  if (!token || scheme?.toLowerCase() !== 'bearer') return null
  return tryVerifyJwt(token, 'access')?.sub ?? null
}

/** 计算本请求命中的桶（导出供测试） */
export function bucketsFor(req: Request, rules: Record<string, RateRule>): BucketHit[] {
  const ip = clientIp(req)
  const path = req.path
  const hits: BucketHit[] = []
  const add = (rule: string, subject: string): void => {
    const def = rules[rule]
    if (def && def.capacity > 0) hits.push({ key: `${rule}:${subject}`, rule: def })
  }

  add('ip_all', ip)
  const userId = userOf(req)
  if (userId) add('user_all', userId)

  if (req.method === 'POST') {
    if (path === '/api/v1/draw/execute') {
      if (userId) {
        add('draw_user', userId)
        add('draw_user_min', userId)
      }
      add('draw_ip', ip)
    } else if (path === '/api/v1/auth/login') {
      add('login_ip', ip)
      const phone = phoneOfLoginBody(req.body)
      if (phone) add('login_phone', phone)
    } else if (path === '/admin/v1/auth/login') {
      add('admin_login_ip', ip)
    } else if (userId && WRITE_PATHS.some((pattern) => pattern.test(path))) {
      add('write_user', userId)
    }
  }
  return hits
}

export function rateLimitMiddleware(limiter: RateLimiter, rules: Record<string, RateRule> = parseRules(APP_CONFIG.rateLimitRules)) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'OPTIONS') {
      next()
      return
    }
    // ★ `/metrics` 必须永远可达：抓取被限流挡掉，等于"最需要指标的时候监控先瞎了"
    //   （CPU 打满 / 被刷时抓取必然先打 429）。它不参与限流判定，因此也不计入拒绝数。
    //   代价是这条路径没有限流保护 —— 它只返回一段文本、无数据库访问，风险可接受。
    if (isMetricsPath(req.path)) {
      next()
      return
    }
    const hits = bucketsFor(req, rules)
    limiter.take(hits).then(
      (result) => {
        if (result.allowed) {
          next()
          return
        }
        // 计数点放在"确定被拒"这一支：fail-open（异常放行）不算拒绝，
        // 否则 Redis 抖动时告警会被一堆"其实放行了"的请求打爆。
        METRICS.recordRateLimitRejected()
        const retrySec = Math.max(1, Math.ceil(result.retryAfterMs / 1000))
        res.setHeader('Retry-After', String(retrySec))
        if (result.rule) res.setHeader('X-RateLimit-Rule', result.rule)
        res
          .status(429)
          .json(fail(ERROR_CODE.TOO_FREQUENT, (req as TracedRequest).traceId ?? 'server', '操作太频繁，请稍后再试'))
      },
      () => next(),
    )
  }
}
