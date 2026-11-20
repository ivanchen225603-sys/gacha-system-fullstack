/**
 * 用户 handler：U29 分享 / U30 资料 / U31 设置 / U32 保底进度（01 §5.2.6 + §5.2.7）。
 */
import {
  ERROR_CODE,
  PityListSchema,
  ShareCardSchema,
  UpdateSettingsRequestSchema,
  UpdateSettingsResultSchema,
  UserProfileSchema,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import { requireCard, POOLS } from '../fixtures/index.js'
import { getStore } from '../store.js'
import { now, toPityProgress } from '../view.js'
import type { MockRequest } from '../handler-types.js'

/** U29 分享卡片 */
export function shareCard(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const cardId = request.query.cardId ?? ''
  let card
  try {
    card = requireCard(cardId)
  } catch {
    return fail(ERROR_CODE.NOT_FOUND, at)
  }
  const data = ShareCardSchema.parse({
    cardId: card.id,
    shareImageUrl: '',
    miniProgramCodeUrl: '',
    sharePath: `/pages/collection/detail?cardId=${card.id}`,
    title: `${card.name} · ${card.title}`,
    desc: card.tagline,
  })
  return ok(data, at)
}

/** U30 个人中心（一次取回设置，避免二次请求） */
export function profile(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const data = UserProfileSchema.parse({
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
  })
  return ok(data, at)
}

/** U31 设置更新（全量覆盖语义，天然幂等） */
export function updateSettings(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const parsed = UpdateSettingsRequestSchema.safeParse(request.body)
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)
  store.settings = { ...store.settings, ...parsed.data }
  const data = UpdateSettingsResultSchema.parse({ settings: store.settings })
  return ok(data, at)
}

/** U32 保底进度（多池一次返回） */
export function pityList(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const seen = new Set<string>()
  const list = POOLS.filter((pool) => {
    if (seen.has(pool.pityGroup)) return false
    seen.add(pool.pityGroup)
    return true
  }).map((pool) => toPityProgress(pool))
  return ok(PityListSchema.parse({ list }), at)
}
