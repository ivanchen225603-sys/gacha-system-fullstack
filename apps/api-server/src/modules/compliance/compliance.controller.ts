/**
 * 合规接口（U27 / U28）。均需登录：两者都要按 `userId` 读实名与抽卡计数。
 */
import { Body, Controller, Get, Inject, Post } from '@nestjs/common'
import { CurrentUser } from '../../common/auth.guard.js'
import { ComplianceService } from './compliance.service.js'

@Controller('api/v1/compliance')
export class ComplianceController {
  /** 显式 `@Inject`：esbuild（tsx）不产出 `design:paramtypes`，靠类型注入会拿到 undefined */
  constructor(@Inject(ComplianceService) private readonly complianceService: ComplianceService) {}

  /** U27 合规与防沉迷状态 */
  @Get('status')
  status(@CurrentUser({ required: true }) userId: string) {
    return this.complianceService.status(userId)
  }

  /** U28 实名认证（只存掩码 + 哈希） */
  @Post('realname')
  realname(@CurrentUser({ required: true }) userId: string, @Body() body: unknown) {
    return this.complianceService.realname(userId, body)
  }
}
