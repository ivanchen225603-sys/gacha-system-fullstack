/**
 * 资源域模块（U16 / U17 / U18 / U19）。
 *
 * 依赖全部来自 `CoreModule`（@Global）：`StoreService`（仓储）、`AssetService`（资产写入口，
 * 这里只用它的 `walletOf()` 做跨天重置）。因此**不要** import `CoreModule`，
 * 显式 import 只会制造重复实例的错觉。
 *
 * 两个 controller 共用同一个查询 service：路由前缀不同（user / items），
 * 但读的是同一份资产数据，拆两个 service 会引入两份重复的映射逻辑。
 */
import { Module } from '@nestjs/common'
import { AssetController } from './asset.controller.js'
import { AssetQueryService } from './asset.query.service.js'
import { ItemController } from './item.controller.js'

@Module({
  controllers: [AssetController, ItemController],
  providers: [AssetQueryService],
})
export class AssetModule {}
