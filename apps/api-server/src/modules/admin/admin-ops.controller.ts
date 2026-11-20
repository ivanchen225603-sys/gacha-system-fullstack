/**
 * 后台运营接口（B10~B16）。
 *
 * 除 B16 审计日志外都是"读全量聚合"，所以没有用户串行锁；
 * B13 库存调整是唯一的写操作，强制要求 `approvalId` + `reason`。
 */
import { Body, Controller, Get, Inject, Param, Post, Query, UseGuards } from '@nestjs/common'
import { Public } from '../../common/auth.guard.js'
import { optInt } from '../../common/validate.js'
import { AdminGuard, CurrentAdmin, RequirePermission, type AdminContext } from './admin.guard.js'
import { AdminOpsService } from './admin-ops.service.js'

@Public()
@UseGuards(AdminGuard)
@Controller('admin/v1')
export class AdminOpsController {
  constructor(@Inject(AdminOpsService) private readonly opsService: AdminOpsService) {}

  /** B10 流水查询（多条件 + 游标分页） */
  @RequirePermission('record:read')
  @Get('draw/records')
  listRecords(@Query() query: Record<string, unknown>) {
    return this.opsService.listRecords(query)
  }

  /** B11 一键重放校验 */
  @RequirePermission('record:read')
  @Get('draw/records/:id/replay')
  replay(@Param('id') id: string, @CurrentAdmin() admin: AdminContext) {
    return this.opsService.replay(id, admin.username)
  }

  /** B12 限量库存实时余量 */
  @RequirePermission('stock:read')
  @Get('stocks')
  listStocks() {
    return this.opsService.listStocks()
  }

  /** B13 库存调整（审计 + 二次审批单号） */
  @RequirePermission('stock:write')
  @Post('stocks/:poolId/:cardId/adjust')
  adjustStock(
    @Param('poolId') poolId: string,
    @Param('cardId') cardId: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
  ) {
    return this.opsService.adjustStock(poolId, cardId, body, admin.username)
  }

  /** B14 看板总览 */
  @RequirePermission('dashboard:read')
  @Get('dashboard/overview')
  overview(@Query('days') days?: string) {
    return this.opsService.overview(optInt(days) ?? 7)
  }

  /** B15 实时大屏 */
  @RequirePermission('dashboard:read')
  @Get('dashboard/realtime')
  realtime() {
    return this.opsService.realtime()
  }

  /** B16 审计日志 */
  @RequirePermission('audit:read')
  @Get('audit-logs')
  auditLogs(@Query() query: Record<string, unknown>) {
    return this.opsService.auditLogs(query)
  }
}
