/**
 * 卡池与概率公示契约：U01 ~ U05（01 §5.2.1）。
 * 字段名与 01 §3.2 的数据库列一一对应（camelCase ↔ snake_case）。
 */
import { z } from 'zod'
import { zId, zNullableTs, zRate, zTs } from './common.js'
import {
  AnnouncementTypeSchema,
  CardStyleSchema,
  PoolDisplayStatusSchema,
  PoolTypeSchema,
  RaritySchema,
} from '../types/enums.js'

/** 保底进度（对外展示用，01 §4.4：前端零计算，只渲染） */
export const PityProgressSchema = z.object({
  pityGroup: z.string().min(1),
  poolId: zId,
  totalDrawCount: z.number().int().nonnegative(),
  sinceLastSsr: z.number().int().nonnegative(),
  hardAt: z.number().int().positive(),
  softStartAt: z.number().int().positive(),
  softActive: z.boolean(),
  upReady: z.boolean(),
  upMissCount: z.number().int().nonnegative(),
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
export type PityProgress = z.infer<typeof PityProgressSchema>

/** U02 卡池列表项 */
export const PoolSummarySchema = z.object({
  id: zId,
  code: z.string().min(1),
  name: z.string().min(1),
  type: PoolTypeSchema,
  typeLabel: z.string().min(1),
  displayStatus: PoolDisplayStatusSchema,
  startAt: zNullableTs,
  endAt: zNullableTs,
  remainSeconds: z.number().int().nonnegative(),
  hasFreeDraw: z.boolean(),
  totalLimit: z.number().int().nonnegative(),
  usedCount: z.number().int().nonnegative(),
  pityGroup: z.string().min(1),
  shareWith: z.string(),
  tagline: z.string(),
  coverUrl: z.string(),
  /** 列表卡用的 UP 预览（服务端组装，前端不自己 join） */
  upPreview: z.array(
    z.object({
      cardId: zId,
      name: z.string().min(1),
      rarity: RaritySchema,
      thumbUrl: z.string(),
    }),
  ),
})
export type PoolSummary = z.infer<typeof PoolSummarySchema>

export const PoolListSchema = z.object({
  on: z.array(PoolSummarySchema),
  upcoming: z.array(PoolSummarySchema),
  ended: z.array(PoolSummarySchema),
  closed: z.array(PoolSummarySchema),
})
export type PoolList = z.infer<typeof PoolListSchema>

/** U03 卡池详情里的 UP 卡 */
export const UpCardSchema = z.object({
  cardId: zId,
  name: z.string().min(1),
  rarity: RaritySchema,
  weight: z.number().int().nonnegative(),
  rate: zRate,
})
export type UpCard = z.infer<typeof UpCardSchema>

/** U03 卡池详情 */
export const PoolDetailSchema = z.object({
  poolVersion: z.number().int().positive().optional(),
  pool: PoolSummarySchema,
  costType: z.union([z.literal(1), z.literal(2)]),
  costSingle: z.number().int().nonnegative(),
  costTen: z.number().int().nonnegative(),
  schedule: z.object({
    startAt: zNullableTs,
    endAt: zNullableTs,
    timezone: z.string(),
    isVisibleBefore: z.boolean(),
  }),
  up5: z.array(UpCardSchema),
  up4: z.array(UpCardSchema),
  pityProgress: PityProgressSchema,
  hasFree: z.boolean(),
  freeToday: z.number().int().nonnegative(),
  totalLimit: z.number().int().nonnegative(),
  usedCount: z.number().int().nonnegative(),
  ruleVersion: z.string().min(1),
  desc: z.string(),
})
export type PoolDetail = z.infer<typeof PoolDetailSchema>

/** U04 卡池内容一览（未获得展示剪影） */
export const PoolCardItemSchema = z.object({
  cardId: zId,
  name: z.string().min(1),
  title: z.string(),
  rarity: RaritySchema,
  series: z.string(),
  attr: z.string(),
  style: CardStyleSchema,
  color: z.string().min(1),
  thumbUrl: z.string(),
  isUp: z.boolean(),
  isOwned: z.boolean(),
})
export type PoolCardItem = z.infer<typeof PoolCardItemSchema>

/** U05 概率公示 */
export const RarityRateSchema = z.object({
  rarity: RaritySchema,
  label: z.string().min(1),
  baseRate: zRate,
  comprehensiveRate: zRate,
  pityNote: z.string(),
})
export type RarityRate = z.infer<typeof RarityRateSchema>

export const PoolRatesSchema = z.object({
  ruleVersion: z.string().min(1),
  effectiveAt: zTs,
  scope: z.string(),
  rarityRates: z.array(RarityRateSchema),
  up5: z.array(
    z.object({
      cardId: zId,
      name: z.string(),
      weight: z.number().int().nonnegative(),
      rate: zRate,
      shareOfSsr: zRate,
    }),
  ),
  up4: z.array(
    z.object({
      cardId: zId,
      name: z.string(),
      share: zRate,
    }),
  ),
  guaranteeText: z.array(z.string()),
  inheritanceNote: z.string(),
  simulated: z.object({
    sampleSize: z.number().int().positive(),
    simulatedAt: zTs,
    ci95: z.string(),
  }),
})
export type PoolRates = z.infer<typeof PoolRatesSchema>

/** U01 启动聚合接口（首屏唯一请求） */
export const BootstrapSchema = z.object({
  themes: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      swatches: z.array(z.string()).min(1),
    }),
  ),
  defaultTheme: z.string().min(1),
  announcements: z.array(
    z.object({
      id: zId,
      type: AnnouncementTypeSchema,
      title: z.string().min(1),
      pin: z.boolean(),
    }),
  ),
  activePools: z.array(z.object({ id: zId, name: z.string().min(1) })),
  compliance: z.object({
    realnameRequired: z.boolean(),
    warnThresholds: z.array(z.number().int().positive()),
  }),
  serverTime: zTs,
})
export type Bootstrap = z.infer<typeof BootstrapSchema>
