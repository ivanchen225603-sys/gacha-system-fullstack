/**
 * `GET /metrics` —— Prometheus 抓取端点（exposition format 0.0.4）。
 *
 * 三个"必须"，任何一条不满足端点就失去意义：
 *  1. **不鉴权**（`@Public()`）：Prometheus / 网关探针不会带业务 token，
 *     用登录态挡监控等于自断观测。
 *  2. **不被限流**（`rate-limit.ts` 里按路径放行）：被限流挡掉意味着
 *     "最需要指标的时候（被刷/过载）监控先瞎"，而且 429 抓取本身会掩盖故障。
 *  3. **不被自己统计**（`trace.middleware.ts` 里跳过采样）：否则抓取频率会改变
 *     P99 与请求计数的形状，指标不再只反映业务。
 *
 * 用 `@Res()` 直写而不是 `return string`：全局 `ResponseInterceptor` 会把返回值
 * 包成 `{ code, message, data, traceId, serverTime }` 的 JSON 包络，那就不是
 * Prometheus 文本了。`@Res()`（不带 `passthrough`）告诉 Nest"响应由我自己写"，
 * 拦截器链仍会跑，但它的返回值会被丢弃（Nest 的 `isResponseHandled` 分支）。
 * 这条路径上唯一的框架行为是拦截器里那句 `response.status(200)`，在 `send()`
 * 之后只是改内存里的 statusCode，不会二次发送。
 *
 * 用 `Buffer` 而不是字符串发送，是为了保住 `Content-Type` 的**参数顺序**：
 * Express 对 string 体会用 `content-type` 库重排参数（实测 `text/plain;
 * version=0.0.4; charset=utf-8` 被改成 `text/plain; charset=utf-8;
 * version=0.0.4`）。两者 RFC 等价，但抓取/巡检脚本里按契约字符串 grep 时会
 * 误报，所以这里绕开字符串分支。
 */
import { Controller, Get, Res } from '@nestjs/common'
import type { Response } from 'express'
import { Public } from '../../common/auth.guard.js'
import {
  PROMETHEUS_CONTENT_TYPE,
  renderPrometheus,
  startEventLoopMonitoring,
} from '../../infra/metrics.js'

@Public()
@Controller()
export class MetricsController {
  @Get('metrics')
  scrape(@Res() res: Response): void {
    // 懒启动事件循环采样（幂等）：没人抓指标时不留常驻定时器。
    // 延迟是"上次抓取以来"的 gauge，所以第一次抓取拿到的是"启动到首次抓取"这段，
    // 从第二次抓取起才是标准语义。
    startEventLoopMonitoring()
    res.setHeader('Content-Type', PROMETHEUS_CONTENT_TYPE)
    // 抓取端点绝不能被中间缓存/网关缓存住：Prometheus 要的是"此刻"。
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).send(Buffer.from(renderPrometheus(), 'utf8'))
  }
}
