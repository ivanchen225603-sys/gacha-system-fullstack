/**
 * 进程内指标采集（B15 实时大屏的数据源）+ 零依赖 Prometheus 文本导出（`GET /metrics`）。
 *
 * 为什么不用 Prometheus 客户端：本项目是单进程内存实现，引入一整套
 * registry + 拉取端点只为回答"近 1 分钟 P99 多少"并不划算。这里用固定容量
 * 的环形数组存最近 N 次请求耗时，O(1) 写入、O(n log n) 只在被查询时发生
 * （大屏 5s 刷一次，完全够）。`/metrics` 同样是手写字符串拼接：全部指标只有
 * 6 个，多一个依赖（prom-client）就多一份版本锁定与启动期副作用，收益为负。
 *
 * ★ 明确边界：这是**单实例**指标。多 Pod 部署时 P99 必须由网关/APM 汇总，
 *   本接口届时只作为"单个 Pod 自检"的补充（Prometheus 侧靠 `instance` 标签区分）。
 */
import { monitorEventLoopDelay, type Histogram } from 'node:perf_hooks'

/**
 * `/metrics` 的路径。
 *
 * 单独导出是因为**三个**关心"这个端点要特殊对待"的地方必须共用同一个值：
 * `trace.middleware` 不采样它（否则自污染）、`rate-limit` 放行它、controller 注册它。
 * 各自写死字符串的话，改路径只改一处就会让"自污染 / 抓取被限流"悄悄回来。
 */
export const METRICS_PATH = '/metrics'

/** Prometheus exposition 0.0.4 的 Content-Type（`version` 参数是抓取端识别的关键字） */
export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8'

/**
 * 事件循环延迟的采样间隔（ms），同时也是"期望间隔"。
 *
 * `monitorEventLoopDelay` 记录的是**相邻两次回调的实际间隔**，空闲时约等于这个值
 * （Windows 定时器粒度粗，10ms 实测会落到约 15ms），所以上报前要减掉它。
 */
const EVENT_LOOP_RESOLUTION_MS = 10

/** 一个计数器样本：标签三元组 + 累计值（与 Prometheus 的 label set 一一对应） */
export interface HttpCounter {
  method: string
  route: string
  status: number
  value: number
}

class MetricsRecorder {
  /** 环形缓冲容量：1 万条 ≈ 峰值 1000 QPS 下最近 10 秒 */
  private readonly capacity = 10_000
  private readonly samples = new Float64Array(this.capacity)
  private cursor = 0
  private filled = 0
  /** 每个采样点的时间戳，用于"近 N 秒"过滤 */
  private readonly stamps = new Float64Array(this.capacity)
  private startedAt = Date.now()
  private total = 0
  /**
   * 按 `方法 + 路由模板 + 状态码` 聚合的计数器。
   *
   * 用 Map 而不是数组：键的数量由路由数决定（≈ 路由数 × 状态码数），**不随 QPS 增长**；
   * 环形缓冲只回答"最近 60s 的分布"，回答不了"累计打了多少次 500"。
   */
  private readonly httpCounters = new Map<string, HttpCounter>()
  private rateLimitRejected = 0

  record(durationMs: number, at = Date.now()): void {
    this.samples[this.cursor] = durationMs
    this.stamps[this.cursor] = at
    this.cursor = (this.cursor + 1) % this.capacity
    this.filled = Math.min(this.filled + 1, this.capacity)
    this.total += 1
  }

  /**
   * 记录一条**已完成**的 HTTP 请求（由 `traceMiddleware` 在 `finish` 时调用）。
   *
   * `route` 必须是**路由模板**（`/api/v1/pools/:id`）而不是真实路径：
   * 真实路径里带 userId / UUID 时每个用户都会生成一条时间序列，Prometheus 的
   * 基数会被打爆（这是它在生产上最常见的死法）。拿不到路由（404 / body 解析失败）
   * 时由调用方统一记成 `unmatched`，基数恒定。
   */
  recordHttp(method: string, route: string, status: number): void {
    const key = `${method} ${route} ${status}`
    const current = this.httpCounters.get(key)
    if (current) {
      current.value += 1
      return
    }
    this.httpCounters.set(key, { method, route, status, value: 1 })
  }

  /**
   * 限流拒绝计数。
   *
   * 记在中间件这一层而不是 `MemoryRateLimiter` / `RedisRateLimiter` 里：
   * 两种实现共用同一个 `rateLimitMiddleware`，"被拒"是中间件的语义，
   * 计数器只该有一份，否则内存版和 Redis 版会各记一半。
   */
  recordRateLimitRejected(): void {
    this.rateLimitRejected += 1
  }

  /** 计数器快照（按路由/方法/状态排序，保证同一状态渲染出的文本稳定） */
  httpCounterSnapshot(): HttpCounter[] {
    return [...this.httpCounters.values()]
      .map((counter) => ({ ...counter }))
      .sort(
        (a, b) =>
          a.route.localeCompare(b.route) ||
          a.method.localeCompare(b.method) ||
          a.status - b.status,
      )
  }

  /** 累计被限流拒绝的次数（进程级，不按路由拆分：拒绝时根本还没匹配到路由） */
  rateLimitRejectedTotal(): number {
    return this.rateLimitRejected
  }

  /** 近 `windowSec` 秒的分位数；样本不足时返回 null（不编造数字） */
  snapshot(windowSec = 60): {
    windowSec: number
    requests: number
    qps: number
    p50Ms: number | null
    p95Ms: number | null
    p99Ms: number | null
    maxMs: number | null
    totalRequests: number
    uptimeSec: number
  } {
    const since = Date.now() - windowSec * 1000
    const values: number[] = []
    for (let i = 0; i < this.filled; i += 1) {
      if ((this.stamps[i] ?? 0) >= since) values.push(this.samples[i] ?? 0)
    }
    values.sort((a, b) => a - b)
    const pick = (ratio: number): number | null => {
      if (values.length === 0) return null
      const index = Math.min(values.length - 1, Math.floor(values.length * ratio))
      return Number((values[index] ?? 0).toFixed(2))
    }
    return {
      windowSec,
      requests: values.length,
      qps: Number((values.length / windowSec).toFixed(2)),
      p50Ms: pick(0.5),
      p95Ms: pick(0.95),
      p99Ms: pick(0.99),
      maxMs: values.length ? Number((values[values.length - 1] ?? 0).toFixed(2)) : null,
      totalRequests: this.total,
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
    }
  }

  reset(): void {
    this.cursor = 0
    this.filled = 0
    this.total = 0
    this.startedAt = Date.now()
    this.httpCounters.clear()
    this.rateLimitRejected = 0
  }
}

export const METRICS = new MetricsRecorder()

// -----------------------------------------------------------------------------
// 自观测排除
// -----------------------------------------------------------------------------

/** `/metrics` 自身（含尾斜杠写法）是否命中：trace 与限流都用它排除，避免两处口径漂移 */
export function isMetricsPath(path: string): boolean {
  return path === METRICS_PATH || path === `${METRICS_PATH}/`
}

// -----------------------------------------------------------------------------
// 事件循环延迟（node:perf_hooks）
// -----------------------------------------------------------------------------

let eventLoopHistogram: Histogram | null = null

/**
 * 启动事件循环延迟采样（幂等）。
 *
 * 为什么不在本模块被 `import` 时启动：模块加载不等于进程已经起来（测试会反复建/销毁
 * 应用），import 期挂定时器会让单测拿到与生产不同的起点、也会让"指标从哪一刻开始"失去
 * 明确语义。改由 `MetricsModule.onModuleInit()` 调用，即"应用启动时初始化"。
 * `monitorEventLoopDelay` 的内部定时器是 unref 的，不会阻止进程退出。
 */
export function startEventLoopMonitoring(): void {
  if (eventLoopHistogram) return
  const histogram = monitorEventLoopDelay({ resolution: EVENT_LOOP_RESOLUTION_MS })
  histogram.enable()
  eventLoopHistogram = histogram
}

/**
 * 停止采样并释放直方图（幂等）。
 *
 * 用途有两个：
 *  1. 进程优雅退出时显式 disable，别让原生定时器干扰 worker teardown；
 *  2. 测试收尾。这是实测出来的必要性：定时器虽然 unref，但多个测试 worker
 *     带着直方图退出时，在 Windows 上偶发 `Worker exited unexpectedly`。
 *     现在改为首次抓取才启动（见 `MetricsController`），绝大多数测试进程根本不会启动它。
 */
export function stopEventLoopMonitoring(): void {
  if (!eventLoopHistogram) return
  // `@types/node` 把 `monitorEventLoopDelay()` 的返回值标成 `Histogram`，
  // 但运行时它其实是 `IntervalHistogram`（多了 enable/disable）。
  // 类型没声明 disable，这里显式窄化，别为了它把整个变量类型改成 any。
  const stoppable = eventLoopHistogram as unknown as { disable?: () => void }
  stoppable.disable?.()
  eventLoopHistogram = null
}

/**
 * 读一次分位数并 **reset**。
 *
 * ★ 必须 reset：`monitorEventLoopDelay` 给出的是**进程启动至今的累计直方图**。
 *   不 reset 时，抓取间隔内的尖峰会被历史样本稀释（跑了 1 天后 1 分钟的卡顿
 *   在 p99 上几乎看不见），而且重启一次基线就变一次，告警阈值无法固定。
 *   reset 后每次抓取的数值代表"上次抓取以来"的分布，符合 gauge 的语义。
 *
 * 单位换算：直方图记录纳秒，且记录的是**相邻两次回调的实际间隔**，空闲时该间隔
 * ≈ `resolution`。直接除以 1e6 上报会把"采样间隔"当成"延迟"（Windows 上基线
 * 甚至稳定在 15ms 左右），所以减掉期望间隔并夹到 0，只留真正的额外延迟。
 */
export function eventLoopLagSnapshot(): { p50Ms: number; p99Ms: number } | null {
  const histogram = eventLoopHistogram
  if (!histogram) return null
  const toLagMs = (ns: number): number => {
    const lagMs = ns / 1e6 - EVENT_LOOP_RESOLUTION_MS
    return lagMs > 0 ? Number(lagMs.toFixed(2)) : 0
  }
  const snapshot = { p50Ms: toLagMs(histogram.percentile(50)), p99Ms: toLagMs(histogram.percentile(99)) }
  histogram.reset()
  return snapshot
}

// -----------------------------------------------------------------------------
// Prometheus 文本渲染
// -----------------------------------------------------------------------------

/** 标签值转义：`\` / `"` / 换行是 exposition 格式里唯三需要处理的字符 */
function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
}

/**
 * 渲染 Prometheus 文本格式（exposition format 0.0.4）。
 *
 * 逻辑很薄，但三处细节不能省：
 *  1. 标签值必须转义，否则带引号的路由会让**整条样本**解析失败；
 *  2. 输出顺序必须稳定（计数器按路由排序）：抓取端无所谓，但 diff / 单测 / 人眼
 *     排查都靠"同一状态输出同一文本"；
 *  3. 文本以 `\n` 结尾：规范要求，缺了最后一行部分解析器会吞掉。
 *
 * 分位数用 gauge 而不是 summary：环形缓冲只保存最近 N 条的耗时样本，
 * 不保存总和与总数，给不出 summary 的 `_sum` / `_count`，硬凑反而会误导。
 * 每次抓取给的是瞬时快照，gauge 是语义正确的类型。
 */
export function renderPrometheus(): string {
  const lines: string[] = []
  const header = (name: string, help: string, type: 'counter' | 'gauge'): void => {
    // HELP 是常量文本（不含反斜杠/换行），无需转义
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`)
  }

  header('aichar_http_requests_total', '进程启动以来按 方法/路由模板/状态码 分组的请求数', 'counter')
  for (const counter of METRICS.httpCounterSnapshot()) {
    const labels = `method="${escapeLabelValue(counter.method)}",route="${escapeLabelValue(counter.route)}",status="${counter.status}"`
    lines.push(`aichar_http_requests_total{${labels}} ${counter.value}`)
  }

  // 分位数来自环形缓冲的最近 60 秒窗口（与 B15 大屏同一口径，避免两处读数不一致）
  const duration = METRICS.snapshot(60)
  header('aichar_http_request_duration_ms', '最近 60 秒请求耗时分位数（毫秒）', 'gauge')
  for (const [quantile, value] of [
    ['0.5', duration.p50Ms],
    ['0.95', duration.p95Ms],
    ['0.99', duration.p99Ms],
  ] as const) {
    // 窗口内无样本时输出 0：省略这一行会让告警规则在低流量时段因 missing series
    // 误触发；这里的 0 表达"本窗口没有请求"，不是"请求耗时 0ms"。
    lines.push(`aichar_http_request_duration_ms{quantile="${quantile}"} ${value ?? 0}`)
  }

  header('aichar_rate_limit_rejected_total', '进程启动以来被限流拒绝（HTTP 429）的请求数', 'counter')
  lines.push(`aichar_rate_limit_rejected_total ${METRICS.rateLimitRejectedTotal()}`)

  // 事件循环延迟：null 表示采样还没启动（理论上 onModuleInit 之后不会出现），
  // 同样输出 0 而不是省略，保证抓取端看到的是稳定的一组序列。
  const lag = eventLoopLagSnapshot() ?? { p50Ms: 0, p99Ms: 0 }
  header('aichar_event_loop_lag_ms', '事件循环额外延迟分位数（毫秒，上次抓取以来的采样）', 'gauge')
  for (const [quantile, value] of [
    ['0.5', lag.p50Ms],
    ['0.99', lag.p99Ms],
  ] as const) {
    lines.push(`aichar_event_loop_lag_ms{quantile="${quantile}"} ${value}`)
  }

  header('aichar_process_uptime_seconds', '进程已运行秒数（process.uptime）', 'gauge')
  lines.push(`aichar_process_uptime_seconds ${Number(process.uptime().toFixed(3))}`)

  header('aichar_process_rss_bytes', '进程常驻内存 RSS，字节（process.memoryUsage().rss）', 'gauge')
  lines.push(`aichar_process_rss_bytes ${process.memoryUsage().rss}`)

  return `${lines.join('\n')}\n`
}
