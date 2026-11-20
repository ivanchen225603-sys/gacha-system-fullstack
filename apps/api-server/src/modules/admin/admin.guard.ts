/**
 * 后台鉴权守卫（与用户端 `AuthGuard` 完全隔离）。
 *
 * 为什么不能复用用户端守卫：后台 token 与用户 token 用同一个签名密钥，
 * 但语义不同（`sub` 是 adminId 而不是 userId）。若共用一套，一个普通玩家
 * 的 access token 拿去打后台接口，会在 `store.users` 里查不到而 401 —— 这是
 * "碰巧安全"，不是"设计安全"。这里用 `platform: 'admin'` 声明式区分，
 * 一旦 token 里没这个字段就直接拒绝。
 *
 * 与全局守卫的关系：后台 controller 标 `@Public()` 让全局守卫放行，
 * 再由本守卫做真正的校验 —— 否则全局守卫会先把 admin token 当用户 token 拒掉。
 */
import { applyDecorators, CanActivate, createParamDecorator, ExecutionContext, Inject, Injectable, SetMetadata, UseGuards } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { ERROR_CODE } from '@aichar/shared/schema'
import { AppError } from '../../common/errors.js'
import { Public } from '../../common/auth.guard.js'
import { verifyJwt } from '../../infra/jwt.js'
import { AdminStateService } from './admin.state.js'

export interface AdminContext {
  adminId: string
  username: string
  role: string
  jti: string
}

export interface AdminRequest extends Request {
  admin?: AdminContext
}

const PERMISSIONS_KEY = 'aichar:admin:permissions'

/** 声明该接口需要的权限点（任一满足即可） */
export const RequirePermission = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions)

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AdminStateService) private readonly state: AdminStateService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AdminRequest>()
    const header = request.headers.authorization
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null
    if (!token) throw new AppError(ERROR_CODE.UNAUTHORIZED, '请先登录后台')

    const payload = verifyJwt(token, 'access')
    if (payload.platform !== 'admin') {
      throw new AppError(ERROR_CODE.NO_PERMISSION, '该凭证不是后台账号')
    }

    const admin = [...this.state.admins.values()].find((row) => row.adminId === payload.sub)
    if (!admin) throw new AppError(ERROR_CODE.UNAUTHORIZED, '后台账号不存在')
    if (!admin.enabled) throw new AppError(ERROR_CODE.ACCOUNT_BANNED, '后台账号已禁用')

    request.admin = {
      adminId: admin.adminId,
      username: admin.username,
      role: admin.role,
      jti: payload.jti,
    }

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (required?.length) {
      const owned = this.state.permissionsOf(admin.role)
      if (!required.some((permission) => owned.includes(permission))) {
        throw new AppError(ERROR_CODE.NO_PERMISSION, `缺少权限：${required.join(' / ')}`)
      }
    }

    return true
  }
}

/** `@AdminOnly()` —— 一个装饰器 = `@Public() + @UseGuards(AdminGuard)` */
export function AdminOnly(): MethodDecorator & ClassDecorator {
  return applyDecorators(Public(), UseGuards(AdminGuard)) as MethodDecorator & ClassDecorator
}

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AdminContext => {
    const request = context.switchToHttp().getRequest<AdminRequest>()
    if (!request.admin) throw new AppError(ERROR_CODE.UNAUTHORIZED, '请先登录后台')
    return request.admin
  },
)
