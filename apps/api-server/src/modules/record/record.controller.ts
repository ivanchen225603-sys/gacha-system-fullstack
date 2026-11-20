/**
 * 记录接口（U09 / U10 / U11）。
 *
 * 与 `DrawController` 共享 `/api/v1/draw` 前缀：Nest 按"控制器 → 具体路径"注册路由，
 * 只要叶子路径不重复就允许共存（`draw/execute` / `draw/records` 互不覆盖）。
 * 拆成独立 controller 是为了让"写链路（抽卡）"与"读链路（记录/统计）"各自演进 ——
 * 读链路将来可以直接切到只读从库，写链路不受影响。
 *
 * 三条接口都要求登录（不加 `@Public()`）：记录是账号级隐私数据。
 * 鉴权失败由全局 `AuthGuard` 抛 401，这里不再重复校验。
 */
import { Controller, Get, Inject, Param, Query } from '@nestjs/common'
import { CurrentUser } from '../../common/auth.guard.js'
import type { RawQuery } from '../pool/pool.service.js'
import { RecordService } from './record.service.js'

@Controller('api/v1/draw')
export class RecordController {
  constructor(@Inject(RecordService) private readonly recordService: RecordService) {}

  /** U09 抽卡记录（游标分页，只看自己的） */
  @Get('records')
  list(@CurrentUser({ required: true }) userId: string, @Query() query: RawQuery) {
    return this.recordService.listRecords(userId, query)
  }

  /**
   * U10 记录详情（可复现判定四要素）。
   *
   * 注意 `records/:recordId` 必须与 U11 的 `stats` 不冲突：`stats` 是静态段，
   * 由 Nest 的路径匹配精确性保证（同层静态段优先于参数段）。
   */
  @Get('records/:recordId')
  detail(
    @CurrentUser({ required: true }) userId: string,
    @Param('recordId') recordId: string,
  ) {
    return this.recordService.recordDetail(userId, recordId)
  }

  /** U11 抽卡统计（统计页 + 理性消费出口） */
  @Get('stats')
  stats(@CurrentUser({ required: true }) userId: string) {
    return this.recordService.stats(userId)
  }
}
