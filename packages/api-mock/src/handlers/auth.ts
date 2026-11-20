/**
 * 鉴权 handler：A01 登录 / A02 刷新 / A03 登出（01 §5.2.7）。
 * M0：验证码任意通过；token 是确定性字符串（不落库，刷新页面即重置）。
 */
import {
  ERROR_CODE,
  LoginRequestSchema,
  LoginResultSchema,
  LogoutResultSchema,
  RefreshRequestSchema,
  RefreshResultSchema,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import { getStore } from '../store.js'
import { now } from '../view.js'
import type { MockRequest } from '../handler-types.js'

const TOKEN_TTL_SECONDS = 7200

let loginCount = 0

/** 供 store 重置时同步（避免"重进应用后 token 仍然有效"的错觉） */
export function resetAuthState(): void {
  loginCount = 0
}

export function login(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const parsed = LoginRequestSchema.safeParse(request.body)
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)
  const { type, phone } = parsed.data

  // M0：任意验证码通过；只有"从没登录过"才标记新用户
  loginCount += 1
  const isNewUser = loginCount === 1
  const store = getStore()
  if (phone) store.profile.phoneMasked = `${phone.slice(0, 3)}****${phone.slice(-4)}`

  // 每日登录任务：登录即视为达成，待用户到任务页领取
  const daily = store.tasks['t1']
  if (daily) {
    daily.progress = Math.max(daily.progress, daily.target)
    if (daily.completedAt === null) daily.completedAt = at
  }


  const data = LoginResultSchema.parse({
    accessToken: `mock-access-${type}-${Date.now().toString(36)}`,
    refreshToken: `mock-refresh-${Date.now().toString(36)}`,
    expiresIn: TOKEN_TTL_SECONDS,
    isNewUser,
    profile: {
      userId: store.profile.userId,
      nickname: store.profile.nickname,
      avatar: store.profile.avatar,
      uid: store.profile.uid,
      phoneMasked: store.profile.phoneMasked,
      badge: store.profile.badge,
      realnameStatus: store.profile.realnameStatus,
      currency: {
        diamond: store.wallet.diamond,
        ticket: store.wallet.ticket,
        dust: store.wallet.dust,
      },
      settings: store.settings,
      createdAt: store.profile.createdAt,
    },
  })
  return ok(data, at)
}

export function refresh(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const parsed = RefreshRequestSchema.safeParse(request.body)
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)
  return ok(
    RefreshResultSchema.parse({
      accessToken: `mock-access-refreshed-${Date.now().toString(36)}`,
      expiresIn: TOKEN_TTL_SECONDS,
    }),
    at,
  )
}

export function logout(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  return ok(LogoutResultSchema.parse({ loggedOutAt: at }), at)
}
