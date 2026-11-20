/**
 * 抽卡契约：U06 执行 / U07 批次详情 / U08 弱网回查（01 §5.2.2）。
 * 硬约束：`cards[]` 的 `seq` 由服务端序列决定，前端不得重排（演出顺序依赖它）。
 */
import { z } from 'zod'
import { zId, zRate, zTs } from './common.js'
import {
  CardStyleSchema,
  PayTypeSchema,
  PityTypeSchema,
  RaritySchema,
} from '../types/enums.js'
import { PityProgressSchema } from './pool.js'

/** 单张抽卡结果 */
export const DrawnCardSchema = z.object({
  seq: z.number().int().min(1).max(10),
  cardId: zId,
  name: z.string().min(1),
  title: z.string(),
  rarity: RaritySchema,
  isUp: z.boolean(),
  isNew: z.boolean(),
  isPityTriggered: z.boolean(),
  pityType: PityTypeSchema,
  style: CardStyleSchema,
  color: z.string().min(1),
  tagline: z.string(),
  /** 表现等级：SSR 900 / SR 550 / R 320 / N 240（ms），前端按它定时长 */
  rarityEffect: z.number().int().positive(),
  /** 卡面大图；为空时前端降级为占位 */
  imageUrl: z.string(),
  /** 列表缩略图；为空时前端降级为占位 */
  thumbUrl: z.string(),
})
export type DrawnCard = z.infer<typeof DrawnCardSchema>

/** 抽卡后钱包快照 */
export const WalletSnapshotSchema = z.object({
  diamond: z.number().int().nonnegative(),
  ticket: z.number().int().nonnegative(),
  dust: z.number().int().nonnegative(),
  freeToday: z.number().int().nonnegative(),
})
export type WalletSnapshot = z.infer<typeof WalletSnapshotSchema>

/** 理性消费弹窗（文案由服务端下发，前端零硬编码，01 §4.7） */
export const ConsumeWarnSchema = z.object({
  level: z.number().int().min(1),
  title: z.string().min(1),
  desc: z.string().min(1),
  actions: z.array(
    z.object({
      key: z.enum(['stats', 'rest', 'continue']),
      label: z.string().min(1),
      type: z.enum(['primary', 'ghost', 'danger']),
      disabled: z.boolean().optional(),
      reason: z.string().optional(),
    }),
  ),
})
export type ConsumeWarn = z.infer<typeof ConsumeWarnSchema>

/** 抽卡响应里的保底进度（对外展示字段，01 §4.4） */
export const DrawPitySchema = z.object({
  pityGroup: z.string().min(1),
  sinceLastSsr: z.number().int().nonnegative(),
  hardAt: z.number().int().positive(),
  softStartAt: z.number().int().positive(),
  softActive: z.boolean(),
  upReady: z.boolean(),
  usedCount: z.number().int().nonnegative(),
  totalLimit: z.number().int().nonnegative(),
  closed: z.boolean(),
  /** 间隔保底：距上次 ≥SR 的抽数（每 `srInterval` 抽必出 ≥SR，跨抽口径） */
  sinceLastSrAbove: z.number().int().nonnegative(),
  /** 间隔保底周期（首版 10） */
  srInterval: z.number().int().positive(),
  /** 间隔保底的最低稀有度（首版 4） */
  srIntervalMinRarity: RaritySchema,
})
export type DrawPity = z.infer<typeof DrawPitySchema>

/** U06 入参 */
export const DrawExecuteRequestSchema = z.object({
  poolId: zId,
  times: z.union([z.literal(1), z.literal(10)]),
  /** 幂等键（服务端 UNIQUE(user_id, request_id)） */
  requestId: z.string().min(8),
  /** 用户看到的报价版本；新请求必须提供。schema可选仅允许旧已结算请求的幂等重放。 */
  expectedPoolVersion: z.number().int().positive().optional(),
  /** 用户选择的支付方式，服务端验证能力与余额。 */
  expectPayType: PayTypeSchema.optional(),
})
export type DrawExecuteRequest = z.infer<typeof DrawExecuteRequestSchema>

/** U06 出参 */
export const DrawExecuteResultSchema = z.object({
  batchId: zId,
  algorithmVersion: z.string().min(1),
  poolVersion: z.number().int().positive(),
  ruleVersion: z.string().optional(),
  poolId: zId,
  times: z.union([z.literal(1), z.literal(10)]),
  /** 实际使用的支付方式（1 免费 / 2 券 / 3 钻石） */
  payType: PayTypeSchema,
  costAmount: z.number().int().nonnegative(),
  cards: z.array(DrawnCardSchema).min(1).max(10),
  pity: DrawPitySchema,
  currency: WalletSnapshotSchema,
  consumeWarn: ConsumeWarnSchema.nullable(),
  queued: z.literal(false),
  createdAt: zTs,
})
export type DrawExecuteResult = z.infer<typeof DrawExecuteResultSchema>

/** U07 批次详情（结构 = U06 的核心三块，不含 consumeWarn） */
export const DrawBatchSchema = z.object({
  batchId: zId,
  poolId: zId,
  poolName: z.string().min(1),
  times: z.union([z.literal(1), z.literal(10)]),
  payType: PayTypeSchema,
  costAmount: z.number().int().nonnegative(),
  raritySummary: z.string().min(1),
  cards: z.array(DrawnCardSchema).min(1).max(10),
  pity: DrawPitySchema,
  createdAt: zTs,
})
export type DrawBatch = z.infer<typeof DrawBatchSchema>

/** U08 弱网回查（只读幂等键状态，绝不触发新抽卡） */
export const DrawRequestStatusSchema = z.object({
  state: z.enum(['DONE', 'PENDING', 'FAILED']),
  requestId: z.string().min(8),
  batchId: zId.nullable(),
  cards: z.array(DrawnCardSchema).nullable(),
  pity: DrawPitySchema.nullable(),
  currency: WalletSnapshotSchema.nullable(),
  preDeductAmount: z.number().int().nonnegative(),
  preDeducted: z.boolean(),
  payType: PayTypeSchema.nullable(),
  estimatedDoneInMs: z.number().int().nonnegative().nullable(),
  failReason: z.string().nullable(),
})
export type DrawRequestStatus = z.infer<typeof DrawRequestStatusSchema>

/** 概率仿真对账（发布门禁用，mock 也给一份基线） */
export const RateSimulationSchema = z.object({
  sampleSize: z.number().int().positive(),
  ssrRate: zRate,
  srRate: zRate,
  rRate: zRate,
  expectedSsrRate: zRate,
  deviation: zRate,
})
export type RateSimulation = z.infer<typeof RateSimulationSchema>

export { PityProgressSchema }
