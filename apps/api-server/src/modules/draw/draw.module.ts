/**
 * 抽卡模块。
 *
 * 依赖全部来自 `CoreModule`（@Global）：仓储、视图翻译、资产、用户串行锁。
 * 本模块只有两个自己的 provider：`DrawService`（引擎）与 `DrawController`。
 */
import { Module } from '@nestjs/common'
import { DrawController } from './draw.controller.js'
import { DrawService } from './draw.service.js'

@Module({
  controllers: [DrawController],
  providers: [DrawService],
  exports: [DrawService],
})
export class DrawModule {}
