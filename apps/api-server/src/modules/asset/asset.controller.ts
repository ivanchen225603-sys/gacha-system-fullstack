/**
 * 用户资源接口（U16 钱包 / U17 货币流水 / U18 券包）。
 *
 * 约定：controller 只 `return 裸 DTO`，由全局 `ResponseInterceptor` 包成
 * `{code,message,data,traceId,serverTime}`；这里**不**调 `ok()`，也不做任何业务计算。
 * 所有路由都要求登录（`@CurrentUser({ required: true })`），业务错误由 service 抛 AppError。
 */
import { Controller, Get, Inject, Query } from '@nestjs/common'
import type { CouponList, LedgerList, Wallet } from '@aichar/shared/schema'
import { CurrentUser } from '../../common/auth.guard.js'
import { AssetQueryService, type LedgerQuery } from './asset.query.service.js'

@Controller('api/v1/user')
export class AssetController {
  // 显式 `@Inject`：tsx(esbuild) 不输出 `design:paramtypes`，类型推导注入在运行时会注成 undefined
  constructor(@Inject(AssetQueryService) private readonly assetQuery: AssetQueryService) {}

  /** U16 钱包 / 资源总览（余额 + 抽卡统计 + 今日消耗） */
  @Get('wallet')
  wallet(@CurrentUser({ required: true }) userId: string): Wallet {
    return this.assetQuery.walletOf(userId)
  }

  /**
   * U17 货币流水（游标分页）。
   * 过滤参数 `currency`(1/2/3) / `bizType` 都是可选的；脏值按"未传"处理，不报错。
   */
  @Get('currency/ledger')
  ledger(
    @CurrentUser({ required: true }) userId: string,
    @Query() query: Record<string, string | undefined>,
  ): LedgerList {
    return this.assetQuery.ledgerOf(userId, query as LedgerQuery)
  }

  /** U18 券包（按过期时间升序，含 `totalValid` 便于前端做角标） */
  @Get('coupons')
  coupons(@CurrentUser({ required: true }) userId: string): CouponList {
    return this.assetQuery.couponsOf(userId)
  }
}
