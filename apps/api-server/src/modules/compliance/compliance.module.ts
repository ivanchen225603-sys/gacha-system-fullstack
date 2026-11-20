/**
 * 合规模块。
 *
 * 只依赖 @Global 的 `CoreModule`（仓储），阈值来自 `@aichar/game-config`，
 * 因此本模块没有任何 `imports`。
 */
import { Module } from '@nestjs/common'
import { ComplianceController } from './compliance.controller.js'
import { ComplianceService } from './compliance.service.js'

@Module({
  controllers: [ComplianceController],
  providers: [ComplianceService],
})
export class ComplianceModule {}
