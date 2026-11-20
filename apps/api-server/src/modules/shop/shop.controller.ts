/**
 * 商店接口（U22 / U23）。
 *
 * 两条都要登录：`boughtCount`（已购数量）与限量判定都按 `userId` 算，
 * 游客看到的"已购 0"没有意义，反而会让人以为记录丢了。
 * controller 只做"取 userId + 转发"，返回裸 DTO 由全局 `ResponseInterceptor` 包络。
 */
import { Body, Controller, Get, Inject, Post } from '@nestjs/common'
import { CurrentUser } from '../../common/auth.guard.js'
import { ShopService } from './shop.service.js'

@Controller('api/v1/shop')
export class ShopController {
  /** 显式 `@Inject`：esbuild（tsx）不产出 `design:paramtypes`，靠类型注入会拿到 undefined */
  constructor(@Inject(ShopService) private readonly shopService: ShopService) {}

  /** U22 商品列表（未开放/下架也返回，用 enabled 表达可购买性） */
  @Get('items')
  items(@CurrentUser({ required: true }) userId: string) {
    return this.shopService.list(userId)
  }

  /** U23 星尘兑换（幂等：同 requestId 回放首次订单） */
  @Post('redeem')
  redeem(@CurrentUser({ required: true }) userId: string, @Body() body: unknown) {
    return this.shopService.redeem(userId, body)
  }
}
