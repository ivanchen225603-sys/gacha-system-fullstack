/**
 * 商店模块。
 *
 * 依赖全部来自 `CoreModule`（@Global）：仓储、资产写入口、用户串行锁。
 * 这里只注册自己的 controller 与 service。
 */
import { Module } from '@nestjs/common'
import { ShopController } from './shop.controller.js'
import { ShopService } from './shop.service.js'

@Module({
  controllers: [ShopController],
  providers: [ShopService],
  exports: [ShopService],
})
export class ShopModule {}
