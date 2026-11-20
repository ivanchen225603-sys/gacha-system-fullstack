/**
 * 鉴权契约：A01 登录 / A02 刷新 / A03 登出（01 §5.2.7）。
 * M0 mock 下任意验证码都通过；`isNewUser` 让启动页可以走"新用户引导"分支。
 */
import { z } from 'zod'
import { zTs } from './common.js'
import { UserProfileSchema } from './user.js'

export const LoginTypeSchema = z.enum(['sms', 'wechat', 'password'])
export type LoginType = z.infer<typeof LoginTypeSchema>

export const LoginRequestSchema = z.object({
  type: LoginTypeSchema,
  phone: z.string().optional(),
  code: z.string().optional(),
  wxCode: z.string().optional(),
  password: z.string().optional(),
})
export type LoginRequest = z.infer<typeof LoginRequestSchema>

export const LoginResultSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
  isNewUser: z.boolean(),
  profile: UserProfileSchema,
})
export type LoginResult = z.infer<typeof LoginResultSchema>

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(8),
})
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>

export const RefreshResultSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
})
export type RefreshResult = z.infer<typeof RefreshResultSchema>

export const LogoutResultSchema = z.object({
  loggedOutAt: zTs,
})
export type LogoutResult = z.infer<typeof LogoutResultSchema>
