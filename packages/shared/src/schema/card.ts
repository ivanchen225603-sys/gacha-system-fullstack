/**
 * 收集与转化契约：U12 我的图鉴 / U13 卡牌详情 / U14 重复转化 / U15 清除新卡标记（01 §5.2.4）。
 */
import { z } from 'zod'
import { cursorPage, zId, zTs } from './common.js'
import { CardStyleSchema, RaritySchema } from '../types/enums.js'

export const MyCardItemSchema = z.object({
  cardId: zId,
  name: z.string().min(1),
  title: z.string(),
  rarity: RaritySchema,
  series: z.string(),
  attr: z.string(),
  style: CardStyleSchema,
  color: z.string().min(1),
  tagline: z.string(),
  /** 列表优先用缩略图，缺省再回落大图；都空时前端走占位卡面 */
  imageUrl: z.string(),
  thumbUrl: z.string(),
  count: z.number().int().nonnegative(),
  isNew: z.boolean(),
  firstObtainedAt: zTs,
  lastObtainedAt: zTs,
})
export type MyCardItem = z.infer<typeof MyCardItemSchema>

export const MyCardListSchema = z.object({
  list: z.array(MyCardItemSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  summary: z.object({
    total: z.number().int().nonnegative(),
    owned: z.number().int().nonnegative(),
    byRarity: z.object({
      r2: z.number().int().nonnegative(),
      r3: z.number().int().nonnegative(),
      r4: z.number().int().nonnegative(),
      r5: z.number().int().nonnegative(),
    }),
  }),
})
export type MyCardList = z.infer<typeof MyCardListSchema>

/** U13 卡牌详情 */
export const CardDetailSchema = z.object({
  card: MyCardItemSchema.omit({ isNew: true, lastObtainedAt: true }).extend({
    description: z.string(),
    imageUrl: z.string(),
    rarityEffect: z.number().int().positive(),
  }),
  owned: z.boolean(),
  count: z.number().int().nonnegative(),
  firstObtainedAt: zTs.nullable(),
  sources: z.array(
    z.object({
      poolId: zId,
      poolName: z.string().min(1),
      obtainedAt: zTs,
    }),
  ),
  /** 驱动转化按钮文案（01 §3.4.1 转化收益梯度） */
  convertPreview: z.object({
    diamond: z.number().int().nonnegative(),
    dust: z.number().int().nonnegative(),
    convertibleCount: z.number().int().nonnegative(),
    disabledReason: z.string().nullable(),
  }),
})
export type CardDetail = z.infer<typeof CardDetailSchema>

/** U14 重复转化（幂等：requestId + cardId） */
export const ConvertRequestSchema = z.object({
  cardId: zId,
  count: z.number().int().min(1),
  requestId: z.string().min(8),
})
export type ConvertRequest = z.infer<typeof ConvertRequestSchema>

export const ConvertResultSchema = z.object({
  diamondGain: z.number().int().nonnegative(),
  dustGain: z.number().int().nonnegative(),
  newCount: z.number().int().nonnegative(),
  currency: z.object({
    diamond: z.number().int().nonnegative(),
    dust: z.number().int().nonnegative(),
  }),
})
export type ConvertResult = z.infer<typeof ConvertResultSchema>

/** U15 清除新卡标记 */
export const MarkReadRequestSchema = z.object({
  cardIds: z.array(zId).min(1),
})
export type MarkReadRequest = z.infer<typeof MarkReadRequestSchema>

export const MarkReadResultSchema = z.object({
  cleared: z.number().int().nonnegative(),
})
export type MarkReadResult = z.infer<typeof MarkReadResultSchema>

export const CardPagedSchema = cursorPage(MyCardItemSchema.omit({ tagline: true }))
export type CardPaged = z.infer<typeof CardPagedSchema>
