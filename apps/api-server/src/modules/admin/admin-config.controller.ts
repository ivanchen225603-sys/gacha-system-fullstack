/**
 * 后台配置接口（B02~B09）。
 *
 * 全部走 `AdminGuard` + 权限点校验；写操作额外要求 `pool:write` / `card:write`
 * 等，避免"审计角色能改配置"这类越权。
 */
import { Body, Controller, Get, Inject, Param, Post, Put, Query, UseGuards } from '@nestjs/common'
import { Public } from '../../common/auth.guard.js'
import { AdminGuard, CurrentAdmin, RequirePermission, type AdminContext } from './admin.guard.js'
import { AdminConfigService } from './admin-config.service.js'

@Public()
@UseGuards(AdminGuard)
@Controller('admin/v1')
export class AdminConfigController {
  constructor(@Inject(AdminConfigService) private readonly configService: AdminConfigService) {}

  // ---- B02 卡池 CRUD -------------------------------------------------------

  @RequirePermission('pool:read')
  @Get('pools')
  listPools(@Query() query: Record<string, unknown>) {
    return this.configService.listPools(query)
  }

  @RequirePermission('pool:read')
  @Get('pools/:id')
  getPool(@Param('id') id: string) {
    return this.configService.getPool(id)
  }

  @RequirePermission('pool:write')
  @Post('pools')
  createPool(@Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.createPool(body, admin.username)
  }

  @RequirePermission('pool:write')
  @Put('pools/:id')
  updatePool(@Param('id') id: string, @Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.updatePool(id, body, admin.username)
  }

  // ---- B03 卡牌 CRUD -------------------------------------------------------

  @RequirePermission('card:read')
  @Get('cards')
  listCards(@Query() query: Record<string, unknown>) {
    return this.configService.listCards(query)
  }

  @RequirePermission('card:read')
  @Get('cards/:id')
  getCard(@Param('id') id: string) {
    return this.configService.getCard(id)
  }

  @RequirePermission('card:write')
  @Post('cards')
  createCard(@Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.upsertCard(null, body, admin.username)
  }

  @RequirePermission('card:write')
  @Put('cards/:id')
  updateCard(@Param('id') id: string, @Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.upsertCard(id, body, admin.username)
  }

  // ---- B04 保底规则 -------------------------------------------------------

  @RequirePermission('rule:read')
  @Get('guarantee-rules')
  listRules() {
    return this.configService.listRules()
  }

  @RequirePermission('rule:write')
  @Post('guarantee-rules')
  upsertRule(@Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.upsertRule(body, admin.username)
  }

  // ---- B05 权重 -----------------------------------------------------------

  @RequirePermission('pool:write')
  @Post('pools/:id/weights')
  setWeights(@Param('id') id: string, @Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.setWeights(id, body, admin.username)
  }

  // ---- B06 排期 -----------------------------------------------------------

  @RequirePermission('pool:write')
  @Put('pools/:id/schedule')
  setSchedule(@Param('id') id: string, @Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.setSchedule(id, body, admin.username)
  }

  // ---- B07 规则模拟 -------------------------------------------------------

  @RequirePermission('rule:read')
  @Post('pools/:id/simulate')
  simulate(@Param('id') id: string, @Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.simulate(id, body, admin.username)
  }

  // ---- B08 发布 / B09 版本 ------------------------------------------------

  @RequirePermission('pool:publish')
  @Post('pools/:id/publish')
  publish(@Param('id') id: string, @Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.configService.publish(id, body, admin.username)
  }

  @RequirePermission('pool:read')
  @Get('pools/:id/versions')
  listVersions(@Param('id') id: string) {
    return this.configService.listVersions(id)
  }
}
