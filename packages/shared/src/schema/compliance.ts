/**
 * 合规契约：U27 合规状态 / U28 实名认证（01 §5.2.6 + §4.7 理性消费）。
 * 注意：`warnThresholds` 与弹窗文案由服务端下发，前端零计算、零硬编码。
 */
import { z } from 'zod'
import { zNullableTs } from './common.js'
import { RealnameStatusSchema } from '../types/enums.js'

export const ComplianceStatusSchema = z.object({
  realnameStatus: RealnameStatusSchema,
  realnameRequired: z.boolean(),
  isMinor: z.boolean(),
  dailyLimit: z.number().int().nonnegative(),
  todayDraws: z.number().int().nonnegative(),
  sessionDraws: z.number().int().nonnegative(),
  warnThresholds: z.array(z.number().int().positive()),
  warnLevel: z.number().int().nonnegative(),
  restUntil: zNullableTs,
  minorNotice: z.string(),
  rules: z.array(
    z.object({
      key: z.string().min(1),
      title: z.string().min(1),
      desc: z.string().min(1),
    }),
  ),
})
export type ComplianceStatus = z.infer<typeof ComplianceStatusSchema>

export const RealnameRequestSchema = z.object({
  realName: z.string().min(2).max(32),
  idCardNo: z.string().min(15).max(18),
  requestId: z.string().min(8),
})
export type RealnameRequest = z.infer<typeof RealnameRequestSchema>

export const RealnameResultSchema = z.object({
  status: RealnameStatusSchema,
  isMinor: z.boolean(),
  verifiedAt: zNullableTs,
  maskedName: z.string().min(1),
  maskedIdCard: z.string().min(1),
})
export type RealnameResult = z.infer<typeof RealnameResultSchema>
