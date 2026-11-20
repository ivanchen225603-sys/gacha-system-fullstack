/**
 * 链路追踪：每个请求生成 traceId，写回响应头 `X-Trace-Id`。
 *
 * 只做一件事：让"用户报障 → 查日志"能对上号。响应体里的 traceId 由
 * `ResponseInterceptor` 从同一处读取，保证头与体一致。
 *
 * 顺带在这里采样耗时与状态码（`finish` 时）：这是唯一"所有请求都会经过、
 * 且能同时拿到路由模板与最终状态码"的位置。
 */
import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { METRICS, isMetricsPath } from '../infra/metrics.js'

export interface TracedRequest extends Request {
  traceId?: string
}

/**
 * 请求的路由标签：优先用 Express 匹配到的**路由模板**（`/api/v1/pools/:id`）。
 *
 * 绝不能把 `req.path` 原始路径当标签：真实路径里带 userId / UUID 时，每个用户
 * 都会长出一条时间序列，把 Prometheus 的基数打爆。拿不到路由（404、body 解析
 * 失败、被限流提前 429）时统一记 `unmatched`，基数恒定。
 */
function routeLabelOf(req: Request): string {
  const route = req.route as { path?: unknown } | undefined
  return typeof route?.path === 'string' ? route.path : 'unmatched'
}

export function traceMiddleware(req: TracedRequest, res: Response, next: NextFunction): void {
  const incoming = req.header('x-trace-id')
  const traceId = incoming && incoming.length <= 64 ? incoming : randomUUID().replace(/-/g, '')
  req.traceId = traceId
  res.setHeader('X-Trace-Id', traceId)

  // ★ `/metrics` 不参与自观测（抓取请求仍然带 traceId，只是不采样）：
  //   监控端点出现在它自己的统计里会同时污染两处 —— 耗时分位数被抓取频率带偏
  //   （15s 抓一次 = 每分钟 4 条固定样本，流量低谷时它对 P99 的权重反而最大），
  //   请求计数器也会随"监控怎么配"变化，而不是随业务变化。
  if (isMetricsPath(req.path)) {
    next()
    return
  }

  // 记录耗时供 B15 实时大屏使用：必须在响应真正发完之后采样，
  // 否则量到的是"处理开始"而不是"处理完成"。状态码同理，只有 finish 时才是最终值。
  const startedAt = Date.now()
  res.once('finish', () => {
    METRICS.record(Date.now() - startedAt)
    METRICS.recordHttp(req.method, routeLabelOf(req), res.statusCode)
  })

  next()
}
