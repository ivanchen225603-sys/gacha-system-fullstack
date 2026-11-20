/**
 * `GET /metrics`（Prometheus 文本端点）。
 *
 * 这里刻意不测"字符串长什么样"（那属于实现细节），而是钉住四条会在真实故障里
 * 直接让监控失效的约束：
 *  1. **不鉴权 / 不被限流**：Prometheus 抓取不带业务 token，也不该被自己配的限流挡住
 *     —— 否则"被刷 / 过载时监控先瞎"，而这正是最需要指标的时刻；
 *  2. **不参与自统计**：抓取请求若进了 `aichar_http_requests_total` 或耗时分布，
 *     "监控"就改变了"被监控的数字"（15s 抓一次 = 每分钟 4 条固定样本，流量低谷时
 *     它对 P99 的权重反而最大）；
 *  3. **计数器随真实请求增长**：固定值 / 不分类的计数器在排障时没有意义；
 *  4. **纯内存模式可用**：本用例的 `createTestApp()` 默认不接 Redis / PG，
 *     观测端点不能依赖被观测系统之外的东西。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseRules } from '../src/common/rate-limit.js'
import { PROMETHEUS_CONTENT_TYPE, stopEventLoopMonitoring } from '../src/infra/metrics.js'
import { createTestApp, type TestContext } from './harness.js'

/** 把 route 里的 `:id`、`/` 等按字面量匹配（路由模板是数据，不是正则） */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 读某条 HTTP 计数器；没有该序列时返回 0（等价于 Prometheus 的"缺失即 0"） */
function counterTotal(body: string, method: string, route: string, status: number): number {
  const pattern = new RegExp(
    `^aichar_http_requests_total\\{method="${method}",route="${escapeRegExp(route)}",status="${status}"\\} (\\d+)$`,
    'm',
  )
  const matched = pattern.exec(body)
  return matched ? Number(matched[1]) : 0
}

function rejectedTotal(body: string): number {
  const matched = /^aichar_rate_limit_rejected_total (\d+)$/m.exec(body)
  return matched ? Number(matched[1]) : 0
}

/** 只取 `aichar_http_requests_total` 的样本行：自污染检查比对的是"这组序列有没有变" */
function counterLines(body: string): string {
  return body
    .split('\n')
    .filter((line) => line.startsWith('aichar_http_requests_total{'))
    .join('\n')
}

/** `{quantile="0.5"} 1.23` 这类分位数样本行（值必须是非负数字） */
function quantileLine(metric: string, quantile: string): RegExp {
  return new RegExp(`^${metric}\\{quantile="${quantile.replace('.', '\\.')}"\\} (\\d+(?:\\.\\d+)?)$`, 'm')
}

describe('GET /metrics（Prometheus 文本端点）', () => {
  let ctx: TestContext

  beforeAll(async () => {
    // 默认组合：内存仓储 + 不限流。同时验证"无 Redis / 无 PG 也能抓"
    ctx = await createTestApp()
  })

  afterAll(async () => {
    await ctx.app.close()
    // 双保险：即使某天关掉了 Nest 的关闭钩子，也不要让采样链残留在 worker 里
    // （残留会导致 `pnpm test` 偶发 "Worker exited unexpectedly"）。
    stopEventLoopMonitoring()
  })

  /** 抓一次 /metrics；顺带断言抓取本身可用（不鉴权、200、Content-Type 精确匹配） */
  async function scrape(app: TestContext = ctx): Promise<string> {
    const res = await app.http().get('/metrics')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe(PROMETHEUS_CONTENT_TYPE)
    return res.text
  }

  it('返回完整指标集：计数器 / 耗时 / 限流 / 事件循环 / 进程', async () => {
    // 先制造真实流量：没有请求就没有耗时分位数，也没有计数器样本
    expect((await ctx.http().get('/api/v1/pools')).status).toBe(200)
    expect((await ctx.http().get('/api/v1/pools/pool_perm')).status).toBe(200)

    const body = await scrape()

    // 文本必须以换行结尾（exposition 0.0.4 的硬要求，缺了最后一行会被解析器吞掉）
    expect(body.endsWith('\n')).toBe(true)
    expect(body).toContain('# TYPE aichar_http_requests_total counter')
    expect(body).toContain('aichar_http_requests_total{method="GET",route="/api/v1/pools",status="200"}')
    // 路由必须是**模板**：带上具体 pool code 说明基数会随数据量爆炸
    expect(body).toContain('route="/api/v1/pools/:code"')
    expect(body).not.toContain('pool_perm')

    for (const quantile of ['0.5', '0.95', '0.99']) {
      expect(body).toMatch(quantileLine('aichar_http_request_duration_ms', quantile))
    }
    for (const quantile of ['0.5', '0.99']) {
      expect(body).toMatch(quantileLine('aichar_event_loop_lag_ms', quantile))
    }
    expect(body).toMatch(/^aichar_rate_limit_rejected_total \d+$/m)
    expect(body).toMatch(/^aichar_process_uptime_seconds \d+(?:\.\d+)?$/m)
    expect(body).toMatch(/^aichar_process_rss_bytes \d+$/m)
  })

  it('_total 计数器是数字，且随真实请求增长', async () => {
    const before = counterTotal(await scrape(), 'GET', '/api/v1/pools', 200)
    expect(Number.isInteger(before)).toBe(true)

    expect((await ctx.http().get('/api/v1/pools')).status).toBe(200)
    expect((await ctx.http().get('/api/v1/pools')).status).toBe(200)

    const after = counterTotal(await scrape(), 'GET', '/api/v1/pools', 200)
    expect(after).toBe(before + 2)
  })

  it('抓取自身不进入 aichar_http_requests_total（自污染检查）', async () => {
    const first = await scrape()
    await scrape()
    const second = await scrape()

    // 两次抓取之间没有任何业务请求：计数器文本必须逐字节一致。
    // 若实现里漏了排除，这里会多出 route="/metrics" 的序列或现有序列 +2/+3。
    expect(counterLines(second)).toBe(counterLines(first))
    expect(second).not.toContain('/metrics')
  })

  it('限流拒绝会 +1，且 /metrics 不因限流返回 429', async () => {
    // 单独起一个 `ip_all=1/60`（整个窗口只放 1 个请求）的应用：第二次请求必然 429，
    // 而抓取 /metrics 若被同一套限流挡住，scrape() 里的 200 断言会直接失败。
    const strict = await createTestApp({ rateLimit: 'memory', rules: parseRules('ip_all=1/60') })
    try {
      const baseline = rejectedTotal(await scrape(strict))

      expect((await strict.http().get('/api/v1/faq')).status).toBe(200) // 用掉唯一的令牌
      const limited = await strict.http().get('/api/v1/faq')
      expect(limited.status).toBe(429)

      const body = await scrape(strict)
      expect(rejectedTotal(body)).toBe(baseline + 1)
    } finally {
      await strict.app.close()
    }
  })
})
