/**
 * 后台模块（B01~B17）。
 *
 * `AdminStateService` 必须导出 —— 守卫要用它查账号与角色权限，
 * 而守卫本身是 `@UseGuards()` 注入的，解析上下文就是本模块。
 */
import { Module } from '@nestjs/common'
import { AdminAuthController } from './admin-auth.controller.js'
import { AdminConfigController } from './admin-config.controller.js'
import { AdminOpsController } from './admin-ops.controller.js'
import { AdminAuthService } from './admin-auth.service.js'
import { AdminConfigService } from './admin-config.service.js'
import { AdminOpsService } from './admin-ops.service.js'
import { AdminGuard } from './admin.guard.js'

@Module({
  controllers: [AdminAuthController, AdminConfigController, AdminOpsController],
  providers: [ AdminAuthService, AdminConfigService, AdminOpsService, AdminGuard],
})
export class AdminModule {}
