/**
 * 记录与统计契约：U09 记录列表 / U10 流水详情 / U11 抽卡统计（01 §5.2.3）。
 */
import { z } from 'zod'
import { cursorPage, zId, zRate, zTs } from './common.js'
import { PityTypeSchema, RaritySchema } from '../types/enums.js'

export const DrawRecordItemSchema = z.object({
  recordId: zId,
  batchId: zId,
  seq: z.number().int().min(1).max(10),
  poolId: zId,
  poolName: z.string().min(1),
  cardId: zId,
  cardName: z.string().min(1),
  rarity: RaritySchema,
  isUp: z.boolean(),
  isNew: z.boolean(),
  isPityTriggered: z.boolean(),
  pityType: PityTypeSchema,
  createdAt: zTs,
})
export type DrawRecordItem = z.infer<typeof DrawRecordItemSchema>

export const DrawRecordListSchema = cursorPage(DrawRecordItemSchema)
export type DrawRecordList = z.infer<typeof DrawRecordListSchema>

/** U10 流水详情（`seed`/`pitySnapshot` 仅审计角色可见；mock 直接返回，前端不展示） */
export const DrawRecordDetailSchema = z.object({
  record: DrawRecordItemSchema,
  seed: z.number().int().nonnegative(),
  algorithmVersion: z.string().min(1),
  pitySnapshot: z.object({
    pityGroup: z.string(),
    sinceLastSsr: z.number().int().nonnegative(),
    /** 间隔保底计数（重放"每 N 抽必出 ≥SR"必须带上，否则无法复现判定） */
    sinceLastSrAbove: z.number().int().nonnegative(),
    upMissCount: z.number().int().nonnegative(),
    usedCount: z.number().int().nonnegative(),
  }),
  poolVersion: z.number().int().positive(),
  ruleVersion: z.string().nullable().optional(),
  drawIndex: z.number().int().nonnegative(),
})
export type DrawRecordDetail = z.infer<typeof DrawRecordDetailSchema>

/** U11 统计 */
export const DrawStatsSchema = z.object({
  totalDraws: z.number().int().nonnegative(),
  ssrCount: z.number().int().nonnegative(),
  srCount: z.number().int().nonnegative(),
  rCount: z.number().int().nonnegative(),
  nCount: z.number().int().nonnegative(),
  ssrRate: zRate,
  avgPityForSsr: z.number().nonnegative(),
  totalDiamondCost: z.number().int().nonnegative(),
  totalTicketCost: z.number().int().nonnegative(),
  collectRate: z.object({
    owned: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    percent: zRate,
  }),
  byRarity: z.object({
    r2: z.number().int().nonnegative(),
    r3: z.number().int().nonnegative(),
    r4: z.number().int().nonnegative(),
    r5: z.number().int().nonnegative(),
  }),
  byPool: z.array(
    z.object({
      poolId: zId,
      poolName: z.string().min(1),
      draws: z.number().int().nonnegative(),
      ssr: z.number().int().nonnegative(),
    }),
  ),
})
export type DrawStats = z.infer<typeof DrawStatsSchema>
