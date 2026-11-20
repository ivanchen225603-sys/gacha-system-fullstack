/**
 * 应用装配（main.ts 与测试基座共用，避免"测试里的中间件顺序和线上不一样"）。
 *
 * 中间件顺序（有讲究）：
 *  trace → CORS → JSON body → 限流 → PG 工作单元 → Nest 路由（守卫/拦截器/过滤器）
 *  - 限流放在工作单元之前：被拒的请求不占数据库连接；
 *  - body 解析放在两者之前：登录限流/加锁要读 body 里的手机号。
 */
import type { INestApplication } from '@nestjs/common'
import { Logger } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Redis } from 'ioredis'
import { APP_CONFIG } from './config.js'
import { traceMiddleware } from './common/trace.middleware.js'
import { ResponseInterceptor } from './common/response.interceptor.js'
import { AllExceptionsFilter } from './common/all-exceptions.filter.js'
import {
  MemoryRateLimiter,
  RedisRateLimiter,
  parseRules,
  rateLimitMiddleware,
  type RateLimiter,
  type RateRule,
} from './common/rate-limit.js'
import { createPool, migrate, type PgPool } from './infra/pg/database.js'
import { PgUnitOfWork } from './infra/pg/uow.js'
import { AdminStateService } from './modules/admin/admin.state.js'

export interface AppInfra {
  limiter: RateLimiter | null
  pool: PgPool | null
  uow: PgUnitOfWork | null
  redis: Redis | null
  close(): Promise<void>
}

export interface InfraOptions {
  storeDriver?: 'memory' | 'pg'
  databaseUrl?: string
  rateLimit?: 'redis' | 'memory' | 'off'
  redisUrl?: string
  /** 测试可直接注入限流器 */
  limiter?: RateLimiter
  migrate?: boolean
}

export function createRedis(url: string): Redis {
  const redis = new Redis(url, {
    lazyConnect: false,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
  })
  redis.on('error', () => undefined) // 由使用方按 fail-open 处理并限频打日志
  return redis
}

export async function createInfra(app: INestApplication, options: InfraOptions = {}): Promise<AppInfra> {
  const logger = new Logger('Infra')
  const storeDriver = options.storeDriver ?? APP_CONFIG.storeDriver
  const rateLimit = options.rateLimit ?? APP_CONFIG.rateLimit

  let redis: Redis | null = null
  let limiter: RateLimiter | null = options.limiter ?? null
  if (!limiter && rateLimit === 'redis') {
    redis = createRedis(options.redisUrl ?? APP_CONFIG.redisUrl)
    limiter = new RedisRateLimiter(redis)
  } else if (!limiter && rateLimit === 'memory') {
    limiter = new MemoryRateLimiter()
  }

  let pool: PgPool | null = null
  let uow: PgUnitOfWork | null = null
  if (storeDriver === 'pg') {
    pool = createPool(options.databaseUrl ?? APP_CONFIG.databaseUrl, APP_CONFIG.pgPoolMax)
    if (options.migrate !== false) await migrate(pool)
    uow = new PgUnitOfWork(pool, app.get(AdminStateService))
    const seeded = await uow.ensureSeeded()
    if (seeded.admin || seeded.demo) logger.log(`首次启动已写入种子：admin=${seeded.admin} demo=${seeded.demo}`)
  }

  return {
    limiter,
    pool,
    uow,
    redis,
    async close() {
      await limiter?.close?.()
      await pool?.end()
      if (redis && redis.status !== 'end') redis.disconnect()
    },
  }
}

export function configureApp(
  app: INestApplication,
  infra: AppInfra,
  options: { cors?: boolean; rules?: Record<string, RateRule> } = {},
): void {
  const express = app as NestExpressApplication
  express.use(traceMiddleware)
  if (options.cors !== false) {
    // 小程序不走浏览器 CORS，H5 与后台需要；生产应由网关收敛白名单
    express.enableCors({ origin: true, credentials: true, exposedHeaders: ['X-Trace-Id', 'Retry-After'] })
  }
  if (APP_CONFIG.trustProxy) express.set('trust proxy', true)
  // body 上限 1MB：抽卡请求体只有几 KB，放大只会给攻击面
  express.useBodyParser('json', { limit: '1mb' })
  if (infra.limiter) express.use(rateLimitMiddleware(infra.limiter, options.rules ?? parseRules(APP_CONFIG.rateLimitRules)))
  if (infra.uow) express.use(infra.uow.middleware())
  express.useGlobalInterceptors(new ResponseInterceptor())
  express.useGlobalFilters(new AllExceptionsFilter())
  /**
   * 打开 Nest 的关闭钩子。
   *
   * 为什么必须有：`onApplicationShutdown` / `onModuleDestroy` 只有在这个开关打开时
   * 才会被调用（Nest 的默认行为是**不**调用，以免应用被 SIGTERM 时做了一半清理）。
   * 当前唯一的消费者是 `MetricsModule`（释放事件循环延迟采样的原生直方图）。
   *
   * 不打开会有一个很难查的症状：测试里反复建/销毁应用时采样链留在进程里，
   * 全量跑 `vitest` 偶发 `Error: Worker exited unexpectedly`，而单独跑同一个
   * 测试文件却永远通过。
   */
  express.enableShutdownHooks()
}
