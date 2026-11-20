/**
 * 背包接口（U19 `GET /api/v1/items/mine`）。
 *
 * 为什么单独一个 controller 而不是塞进 `AssetController`：路由前缀不同
 * （`/api/v1/user/**` vs `/api/v1/items/**`）。硬把一个类加两个 `@Controller`
 * 装饰器是不行的，写成 `@Get('/api/v1/items/mine')` 又会在 `/api/v1/user` 前缀下
 * 拼成 `/api/v1/user/api/v1/items/mine`，所以按前缀拆两个类最省事也最清晰。
 */
import { Controller, Get, Inject } from '@nestjs/common'
import type { ItemList } from '@aichar/shared/schema'
import { CurrentUser } from '../../common/auth.guard.js'
import { AssetQueryService } from './asset.query.service.js'

@Controller('api/v1/items')
export class ItemController {
  // 显式 `@Inject`：tsx(esbuild) 不输出 `design:paramtypes`，类型推导注入在运行时会注成 undefined
  constructor(@Inject(AssetQueryService) private readonly assetQuery: AssetQueryService) {}

  /** U19 我的背包（徽章 / 自选卡 / 头像框 / 券包道具，只读自己的） */
  @Get('mine')
  mine(@CurrentUser({ required: true }) userId: string): ItemList {
    return this.assetQuery.itemsOf(userId)
  }
}
