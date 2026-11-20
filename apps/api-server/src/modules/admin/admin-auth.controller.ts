/**
 * 后台鉴权与 RBAC 接口（B01 / B17）。
 *
 * B01 必须**不带** AdminGuard（否则登录接口自己要求登录，形成死循环），
 * 但仍要 `@Public()` 让全局用户守卫放行 —— 两个守卫的放行条件是叠加的。
 */
import { Body, Controller, Get, Inject, Param, Post, Put, Req, UseGuards } from '@nestjs/common'
import type { Request } from 'express'
import { Public } from '../../common/auth.guard.js'
import { AdminAuthService } from './admin-auth.service.js'
import { AdminGuard, CurrentAdmin, RequirePermission, type AdminContext } from './admin.guard.js'

@Controller('admin/v1')
export class AdminAuthController {
  constructor(@Inject(AdminAuthService) private readonly authService: AdminAuthService) {}

  /** B01 账号密码登录（首版 MFA 只校验"传没传"） */
  @Public()
  @Post('auth/login')
  login(@Body() body: unknown, @Req() request: Request) {
    return this.authService.login(body, request.ip ?? '')
  }

  /** B17 后台账号列表 */
  @Public()
  @UseGuards(AdminGuard)
  @RequirePermission('rbac:write')
  @Get('users')
  listUsers() {
    return this.authService.listUsers()
  }

  /** B17 新增后台账号 */
  @Public()
  @UseGuards(AdminGuard)
  @RequirePermission('rbac:write')
  @Post('users')
  createUser(@Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.authService.createUser(body, admin.username)
  }

  /** B17 修改后台账号（角色 / 启用状态 / 重置密码） */
  @Public()
  @UseGuards(AdminGuard)
  @RequirePermission('rbac:write')
  @Put('users/:username')
  updateUser(
    @Param('username') username: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
  ) {
    return this.authService.updateUser(username, body, admin.username)
  }

  /** B17 角色列表 */
  @Public()
  @UseGuards(AdminGuard)
  @Get('roles')
  listRoles() {
    return this.authService.listRoles()
  }

  /** B17 新建/修改角色权限 */
  @Public()
  @UseGuards(AdminGuard)
  @RequirePermission('rbac:write')
  @Post('roles')
  upsertRole(@Body() body: unknown, @CurrentAdmin() admin: AdminContext) {
    return this.authService.upsertRole(body, admin.username)
  }
}
