/**
 * 集成测试基座：真的把 Nest 应用拉起来，用 supertest 打真实 HTTP。
 *
 * 为什么不单测 service：
 *   本项目最容易坏的地方不是业务函数（那些有 `shared/domain` 的单测兜着），
 *   而是**装配**——全局守卫是否漏放行、拦截器是否重复包、路由是否冲突、
 *   zod 出参是否某处少给一个字段。这些只有走完整 HTTP 栈才暴露。
 *
 * 每个 `beforeEach` 都把仓储与指标重置回种子状态，保证用例之间零耦合。
 */
import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { SuperTest, Test as SuperTestRequest } from 'supertest'
import { AppModule } from '../src/app.module.js'
import { StoreService } from '../src/infra/store.service.js'
import { seedStore } from '../src/infra/seed.js'
import { configureApp, createInfra, type AppInfra, type InfraOptions } from '../src/bootstrap.js'
import type { RateRule } from '../src/common/rate-limit.js'
import { DEMO_PHONE } from '../src/infra/seed.js'

export interface TestContext {
  app: INestApplication
  http: () => SuperTest<SuperTestRequest>
  /** 演示账号的 access token（懒加载，首次调用时登录） */
  token: () => Promise<string>
  /** 直接用仓储改状态（造边界条件用） */
  store: () => StoreService['store']
  /** 基础设施句柄（PG 池 / 工作单元 / 限流器），测试结束需 `infra.close()` */
  infra: AppInfra
}

/**
 * 默认：内存仓储 + 关闭限流（与线上装配走同一个 `configureApp`，只是驱动不同）。
 * 限流/PG 专项用例通过 options 打开。
 */
export async function createTestApp(
  options: InfraOptions & { rules?: Record<string, RateRule> } = {},
): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile()

  const app = moduleRef.createNestApplication({ logger: false })
  const infra = await createInfra(app, { storeDriver: 'memory', rateLimit: 'off', ...options })
  configureApp(app, infra, { cors: false, rules: options.rules })
  await app.init()

  const storeService = app.get(StoreService)
  let cachedToken: string | null = null

  return {
    app,
    infra,
    http: () => request(app.getHttpServer()) as unknown as SuperTest<SuperTestRequest>,
    store: () => storeService.store,
    token: async () => {
      if (cachedToken) return cachedToken
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ type: 'sms', phone: DEMO_PHONE, code: '123456' })
      const body = res.body as { code: number; data?: { accessToken: string } }
      if (body.code !== 0 || !body.data?.accessToken) {
        throw new Error(`登录失败：${JSON.stringify(res.body)}`)
      }
      cachedToken = body.data.accessToken
      return cachedToken
    },
  }
}

/**
 * 每个用例前重置到种子态（等价于"重启服务 + 跑种子脚本"）。
 *
 * ★ 刻意**不**重置 `METRICS`：它是进程级指标（近 60s 请求数与分位数），
 *   属于"系统观测"而不是"业务状态"。在用例之间清零会让"实时大屏"类断言
 *   永远读到 0 —— 因为当前这条请求要等响应发完（`res.once('finish')`）才会计入，
 *   在 handler 里读到的必然是"清零后、本条之前"的样本。
 */
export function resetState(ctx: TestContext): void {
  const store = ctx.store()
  store.reset()
  seedStore(store)
}

/** 断言统一包络的基本形状（每个接口都该满足） */
export function expectEnvelope(body: unknown): { code: number; message: string; data: unknown; traceId: string; serverTime: number } {
  const envelope = body as Record<string, unknown>
  if (typeof envelope.code !== 'number') throw new Error(`响应缺少 code：${JSON.stringify(body)}`)
  if (typeof envelope.traceId !== 'string') throw new Error('响应缺少 traceId')
  if (typeof envelope.serverTime !== 'number') throw new Error('响应缺少 serverTime')
  return envelope as unknown as { code: number; message: string; data: unknown; traceId: string; serverTime: number }
}

/** Explicitly read the advertised quote for new draw requests; never a server fallback. */
export async function currentPoolVersion(ctx: TestContext, poolId: string): Promise<number | undefined> {
  const res = await ctx.http().get(`/api/v1/pools/${encodeURIComponent(poolId)}`)
  return res.body.data?.poolVersion as number | undefined
}
