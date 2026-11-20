/**
 * 用户契约：U29 分享 / U30 个人资料 / U31 设置 / U32 保底进度（01 §5.2.6 + §5.2.7）。
 * 设置里的 `theme` 默认 goldcloth（与原型 store.js 的 settings.theme 一致）。
 */
import { z } from 'zod'
import { zId, zTs } from './common.js'
import { RealnameStatusSchema } from '../types/enums.js'
import { PityProgressSchema } from './pool.js'

/** U29 分享卡片 */
export const ShareCardSchema = z.object({
  cardId: zId,
  shareImageUrl: z.string(),
  miniProgramCodeUrl: z.string(),
  sharePath: z.string().min(1),
  title: z.string().min(1),
  desc: z.string(),
})
export type ShareCard = z.infer<typeof ShareCardSchema>

/** U30 用户设置（一次取回，避免二次请求） */
export const UserSettingsSchema = z.object({
  theme: z.string().min(1),
  reduceMotion: z.boolean(),
  vibration: z.boolean(),
  skipDefault: z.boolean(),
  sound: z.boolean(),
})
export type UserSettings = z.infer<typeof UserSettingsSchema>

export const UserProfileSchema = z.object({
  userId: zId,
  nickname: z.string().min(1),
  avatar: z.string(),
  uid: z.string().min(1),
  phoneMasked: z.string(),
  badge: z.string(),
  realnameStatus: RealnameStatusSchema,
  currency: z.object({
    diamond: z.number().int().nonnegative(),
    ticket: z.number().int().nonnegative(),
    dust: z.number().int().nonnegative(),
  }),
  settings: UserSettingsSchema,
  createdAt: zTs,
})
export type UserProfile = z.infer<typeof UserProfileSchema>

/** U31 设置更新（全量覆盖语义，天然幂等） */
export const UpdateSettingsRequestSchema = z
  .object({
    theme: z.string().min(1).optional(),
    reduceMotion: z.boolean().optional(),
    vibration: z.boolean().optional(),
    skipDefault: z.boolean().optional(),
    sound: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: '至少传一个设置项' })
export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequestSchema>

export const UpdateSettingsResultSchema = z.object({
  settings: UserSettingsSchema,
})
export type UpdateSettingsResult = z.infer<typeof UpdateSettingsResultSchema>

/** U32 保底进度（多池一次返回） */
export const PityListSchema = z.object({
  list: z.array(PityProgressSchema),
})
export type PityList = z.infer<typeof PityListSchema>
