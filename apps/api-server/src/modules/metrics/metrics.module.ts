/**
 * 观测模块：只挂一个 `GET /metrics`。
 *
 * 为什么单独成模块而不是塞进 `CoreModule`：这个端点**不依赖任何业务服务**
 * （只读进程内指标 + `process`），独立模块让"某天不小心给它加进 Redis/PG
 * 依赖"在 import 层面就不太可能发生；`/metrics` 也因此能在纯内存模式
 * （无 Redis / 无 PG）下工作 —— 观测端点不能要求被观测系统之外的任何东西。
 */
import { Module, type OnApplicationShutdown } from '@nestjs/common'
import { stopEventLoopMonitoring } from '../../infra/metrics.js'
import { MetricsController } from './metrics.controller.js'

@Module({
  controllers: [MetricsController],
})
export class MetricsModule implements OnApplicationShutdown {
  /**
   * 事件循环延迟采样**不再在应用启动时**无条件启动，改为 `/metrics` 首次被抓取时懒启动
   * （见 `metrics.controller.ts`）。原因是一次实测出来的真实故障：
   *
   *   启动时挂采样链 → 每个测试 worker 都会带一个 hrtime 直方图定时器 →
   *   全量跑 `vitest` 时偶发 `Error: Worker exited unexpectedly`，
   *   而单独跑同一个测试文件却永远通过（时序相关，极难定位）。
   *
   * 懒启动的语义也自洽：延迟指标本来就是"上次抓取以来"的 gauge，
   * 没人抓取时不采样完全不影响任何读数，还省掉一个常驻定时器。
   *
   * 这里保留 `onApplicationShutdown` 作为兜底：进程被要求优雅退出时显式 disable，
   * 避免直方图的原生定时器拖慢/干扰 worker 的 teardown。
   */
  onApplicationShutdown(): void {
    stopEventLoopMonitoring()
  }
}
