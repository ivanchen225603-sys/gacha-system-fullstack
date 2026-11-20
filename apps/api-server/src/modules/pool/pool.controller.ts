/**
 * 卡池接口（U01 ~ U05）。
 *
 * 两个 controller：
 *  - `PoolController` → `/api/v1/pools/*`（列表、详情、内容、公示）；
 *  - `BootstrapController` → `/api/v1/app/bootstrap`。
 *
 * 为什么 bootstrap 也放这个文件：它是"卡池域的首屏聚合"（主题 + 公告 + 在售池），
 * 数据源与 U02 完全重合，拆到独立模块只会让两处各自维护一份 summary 装配逻辑。
 * Nest 允许多个 controller 共存在一个模块里，前缀各不相同，互不干扰。
 *
 * 约定：**只 return 裸 DTO**，包络由全局 `ResponseInterceptor` 统一加。
 * 这里自己拼 `{code,message,data}` 会导致 traceId 丢失、错误码被判成成功。
 */
import { Controller, Get, Inject, Param, Query } from '@nestjs/common'
import { Public, CurrentUser } from '../../common/auth.guard.js'
import { PoolService, type RawQuery } from './pool.service.js'

@Controller('api/v1/pools')
@Public()
export class PoolController {
  constructor(@Inject(PoolService) private readonly poolService: PoolService) {}

  /** U02 卡池列表（在售/预告/已结束/已关闭四分组） */
  @Get()
  list(@CurrentUser() userId: string | null, @Query() query: RawQuery) {
    return this.poolService.listPools(userId, query)
  }

  /** U03 卡池详情（路径参数同时接受 id 与 code） */
  @Get(':code')
  detail(@CurrentUser() userId: string | null, @Param('code') code: string) {
    return this.poolService.poolDetail(userId, code)
  }

  /** U04 卡池内容一览（游标分页，未获得卡展示剪影） */
  @Get(':code/cards')
  cards(
    @CurrentUser() userId: string | null,
    @Param('code') code: string,
    @Query() query: RawQuery,
  ) {
    return this.poolService.poolCards(userId, code, query)
  }

  /**
   * U05 概率公示（合规页，规则版本取卡池自身版本）。
   *
   * 需要 `@CurrentUser()`：本接口内要推进 t3「浏览概率公示」任务，而它是 `@Public()`，
   * 游客 userId 为 null（推进逻辑里有判空）。
   */
  @Get(':code/rates')
  rates(@CurrentUser() userId: string | null, @Param('code') code: string) {
    return this.poolService.poolRates(userId, code)
  }
}

/** U01 启动聚合（首屏唯一请求，游客可用） */
@Controller('api/v1/app')
@Public()
export class BootstrapController {
  constructor(@Inject(PoolService) private readonly poolService: PoolService) {}

  @Get('bootstrap')
  bootstrap(@CurrentUser() userId: string | null) {
    return this.poolService.bootstrap(userId)
  }
}
