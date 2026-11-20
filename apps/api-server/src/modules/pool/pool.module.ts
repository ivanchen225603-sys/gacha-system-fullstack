/**
 * 卡池模块（U01 ~ U05）。
 *
 * 依赖 `StoreService` / `ViewService` / `AssetService` 全部来自 `CoreModule`（@Global），
 * 所以这里不写 `imports` —— 显式再 import 一次 `CoreModule` 只会制造循环依赖风险，
 * 且不会改变注入图（@Global 的 provider 已全局可见）。
 */
import { Module } from '@nestjs/common'
import { BootstrapController, PoolController } from './pool.controller.js'
import { PoolService } from './pool.service.js'

@Module({
  controllers: [PoolController, BootstrapController],
  providers: [PoolService],
  exports: [PoolService],
})
export class PoolModule {}
