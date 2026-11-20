/**
 * 服务入口。
 *
 * 装配顺序有讲究：
 *  1. `traceMiddleware` 必须最先挂 —— 否则异常过滤器拿不到 traceId，报错日志无法与响应对齐；
 *  2. 全局拦截器/过滤器在 `listen()` 之前注册，避免首批请求漏包装；
 *  3. **不设全局前缀**：用户端是 `/api/v1/**`、后台是 `/admin/v1/**`，两套前缀不同，
 *     用 `setGlobalPrefix` 反而要写 `exclude`，不如在 controller 上写全路径。
 */
import 'reflect-metadata'
import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module.js'
import { APP_CONFIG, assertRuntimeConfig } from './config.js'
import { keyring } from './infra/jwt.js'
import { configureApp, createInfra } from './bootstrap.js'

async function bootstrap(): Promise<void> {
  // ① 配置自检必须在任何监听之前：缺密钥/缺连接串直接启动失败（fail fast）
  const warnings = assertRuntimeConfig()
  const ring = keyring()

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // 生产环境关掉框架的请求日志，改由 access log 中间件接管
    logger: process.env.NODE_ENV === 'production' ? ['error', 'warn'] : ['error', 'warn', 'log'],
  })
  const logger = new Logger('Bootstrap')
  for (const warning of warnings) logger.warn(warning)

  // ② 基础设施：PG（迁移 + 种子）/ Redis 限流；连不上同样启动失败，而不是带病上线
  const infra = await createInfra(app)
  configureApp(app, infra)
  const shutdown = async (): Promise<void> => {
    await app.close().catch(() => undefined)
    await infra.close().catch(() => undefined)
    process.exit(0)
  }
  process.once('SIGINT', () => void shutdown())
  process.once('SIGTERM', () => void shutdown())

  // 刻意不挂 `ValidationPipe`：本项目契约由 zod（`@aichar/shared/schema`）守护，
  // 入参统一走 `parseOrThrow()`，出参统一走 `Schema.parse()`。
  const host = process.env.API_HOST ?? '127.0.0.1'
  await app.listen(APP_CONFIG.port, host)

  logger.log(`API server listening on http://${host}:${APP_CONFIG.port}`)
  logger.log(
    `store=${APP_CONFIG.storeDriver} rateLimit=${APP_CONFIG.rateLimit} jwtKid=${ring.activeKid}(${ring.keys.size} keys) env=${APP_CONFIG.nodeEnv} pid=${process.pid}`,
  )
}

bootstrap().catch((error: unknown) => {
  console.error('[bootstrap] 启动失败：', error instanceof Error ? error.message : error)
  process.exit(1)
})
