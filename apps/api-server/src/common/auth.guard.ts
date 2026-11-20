/**
 * 鉴权守卫 + 参数装饰器（01 §5.5）。
 *
 * 语义：
 *  - 默认**所有**路由都要求 `Authorization: Bearer <accessToken>`；
 *  - 标 `@Public()` 的（登录、启动聚合、公告、FAQ…）跳过校验，但仍会尝试解析用户
 *    （公告的 `isRead`、卡池的 `usedCount` 都依赖"可选的登录态"）；
 *  - refresh token **不能**当 access 用（`verifyJwt` 用 `typ` 卡住）；
 *  - 登出后 token 进黑名单（`sessions.revoked`），未过期也不再放行。
 */
import { CanActivate, createParamDecorator, ExecutionContext, Inject, Injectable, SetMetadata } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { ERROR_CODE } from '@aichar/shared/schema'
import { AppError } from '../common/errors.js'
import { verifyJwt, type JwtPayload } from '../infra/jwt.js'
import { StoreService } from '../infra/store.service.js'

export const IS_PUBLIC_KEY = 'aichar:public'

/** 标记为"无需登录"（登录/启动/公示类接口） */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true)

/** 请求上挂载的登录态（guard 填充） */
export interface AuthContext {
  userId: string
  jti: string
}

export interface AuthedRequest extends Request {
  auth?: AuthContext
}

function extractToken(request: Request): string | null {
  const header = request.headers.authorization
  if (!header) return null
  const [scheme, token] = header.split(' ')
  if (!token || scheme?.toLowerCase() !== 'bearer') return null
  return token
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(StoreService) private readonly storeService: StoreService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    const token = extractToken(request)

    if (!token) {
      if (isPublic) return true
      throw new AppError(ERROR_CODE.UNAUTHORIZED, '请先登录')
    }

    let payload: JwtPayload
    try {
      payload = verifyJwt(token, 'access')
    } catch (error) {
      // 公开接口带着过期/伪造 token 时不该 401 —— 降级为匿名访问，
      // 否则"公告页在 token 过期后白屏"这种体验问题会一直存在。
      if (isPublic) return true
      throw error
    }

    const session = this.storeService.store.sessions.get(payload.jti)
    if (session?.revoked) {
      if (isPublic) return true
      throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态已失效')
    }

    const user = this.storeService.store.users.get(payload.sub)
    if (!user) {
      if (isPublic) return true
      throw new AppError(ERROR_CODE.UNAUTHORIZED, '账号不存在')
    }
    if (user.banned) throw new AppError(ERROR_CODE.ACCOUNT_BANNED)

    request.auth = { userId: payload.sub, jti: payload.jti }
    return true
  }
}

/**
 * `@CurrentUser()` 取 userId；`@CurrentUser({ required: true })` 在未登录时抛 401。
 *
 * 默认行为是"未登录返回 null"，方便公开接口复用同一套 service
 * （例如 U03 卡池详情：游客也能看，只是 usedCount 全 0）。
 */
export const CurrentUser = createParamDecorator(
  (options: { required?: boolean } | undefined, context: ExecutionContext): string | null => {
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    const userId = request.auth?.userId ?? null
    if (options?.required && !userId) {
      throw new AppError(ERROR_CODE.UNAUTHORIZED, '请先登录')
    }
    return userId
  },
)

/** 取完整登录上下文（需要 jti 做登出时用） */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext | null => {
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    return request.auth ?? null
  },
)
