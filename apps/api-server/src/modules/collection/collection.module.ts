/**
 * 收集与转化模块。
 *
 * 依赖全部来自 `CoreModule`（@Global）：仓储、视图翻译、资产、用户串行锁。
 * 本模块只有自己的 controller 与 service，所以不需要 `imports`。
 */
import { Module } from '@nestjs/common'
import { CollectionController } from './collection.controller.js'
import { CollectionService } from './collection.service.js'

@Module({
  controllers: [CollectionController],
  providers: [CollectionService],
})
export class CollectionModule {}
