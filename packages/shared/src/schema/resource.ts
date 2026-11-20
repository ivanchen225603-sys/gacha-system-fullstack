/**
 * 资源域契约：U16 钱包 / U17 流水 / U18 券包 / U19 背包 / U20 任务 / U21 领取 / U22 商店 / U23 兑换
 * （01 §5.2.5 + §3.4 资源/任务/商店域）
 */
import { z } from 'zod'
import { cursorPage, zId, zNullableTs, zTs } from './common.js'
import {
  CurrencyTypeSchema,
  RewardTypeSchema,
  ShopItemTypeSchema,
  StockTypeSchema,
  TaskActionSchema,
  TaskGroupSchema,
} from '../types/enums.js'

/** U16 钱包 / 资源 */
export const WalletSchema = z.object({
  diamond: z.number().int().nonnegative(),
  ticket: z.number().int().nonnegative(),
  dust: z.number().int().nonnegative(),
  freeToday: z.number().int().nonnegative(),
  freeDate: z.string().min(1),
  drawStats: z.object({
    totalDraws: z.number().int().nonnegative(),
    ssrCount: z.number().int().nonnegative(),
    avgPity: z.number().nonnegative(),
  }),
  todayCost: z.object({
    diamond: z.number().int().nonnegative(),
    ticket: z.number().int().nonnegative(),
    dust: z.number().int().nonnegative(),
  }),
})
export type Wallet = z.infer<typeof WalletSchema>

/** U17 货币流水（currencyName / bizTypeName 由服务端翻译，前端不维护映射表） */
export const LedgerItemSchema = z.object({
  ledgerId: zId,
  currency: CurrencyTypeSchema,
  currencyName: z.string().min(1),
  bizType: z.string().min(1),
  bizTypeName: z.string().min(1),
  changeAmount: z.number().int(),
  balanceAfter: z.number().int().nonnegative(),
  refId: z.string(),
  remark: z.string(),
  createdAt: zTs,
})
export type LedgerItem = z.infer<typeof LedgerItemSchema>

export const LedgerListSchema = cursorPage(LedgerItemSchema)
export type LedgerList = z.infer<typeof LedgerListSchema>

/** U18 券包 */
export const CouponSchema = z.object({
  couponId: zId,
  name: z.string().min(1),
  type: z.literal(1),
  amount: z.number().int().positive(),
  expireAt: zNullableTs,
  status: z.enum(['valid', 'used', 'expired']),
  source: z.string().min(1),
})
export type Coupon = z.infer<typeof CouponSchema>

export const CouponListSchema = z.object({
  list: z.array(CouponSchema),
  totalValid: z.number().int().nonnegative(),
})
export type CouponList = z.infer<typeof CouponListSchema>

/** U19 背包 */
export const ItemSchema = z.object({
  itemId: zId,
  itemType: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  itemTypeName: z.string().min(1),
  itemRefId: z.string(),
  name: z.string().min(1),
  count: z.number().int().nonnegative(),
  expireAt: zNullableTs,
  iconUrl: z.string(),
})
export type Item = z.infer<typeof ItemSchema>

export const ItemListSchema = z.object({
  list: z.array(ItemSchema),
})
export type ItemList = z.infer<typeof ItemListSchema>

/** U20 任务列表 */
export const TaskSchema = z.object({
  taskId: zId,
  group: TaskGroupSchema,
  groupLabel: z.string().min(1),
  name: z.string().min(1),
  desc: z.string(),
  rewardType: RewardTypeSchema,
  rewardAmount: z.number().int().positive(),
  rewardText: z.string().min(1),
  progress: z.number().int().nonnegative(),
  target: z.number().int().positive(),
  completed: z.boolean(),
  claimed: z.boolean(),
  action: TaskActionSchema,
})
export type Task = z.infer<typeof TaskSchema>

export const TaskListSchema = z.object({
  list: z.array(TaskSchema),
  dailyResetAt: zTs,
  unclaimedCount: z.number().int().nonnegative(),
})
export type TaskList = z.infer<typeof TaskListSchema>

/** U21 任务领取（幂等） */
export const ClaimRequestSchema = z.object({
  requestId: z.string().min(8),
})
export type ClaimRequest = z.infer<typeof ClaimRequestSchema>

export const ClaimResultSchema = z.object({
  taskId: zId,
  rewardType: RewardTypeSchema,
  rewardAmount: z.number().int().positive(),
  currency: z.object({
    diamond: z.number().int().nonnegative(),
    ticket: z.number().int().nonnegative(),
    dust: z.number().int().nonnegative(),
  }),
  claimedAt: zTs,
})
export type ClaimResult = z.infer<typeof ClaimResultSchema>

/** U22 商店 */
export const ShopItemSchema = z.object({
  itemId: zId,
  name: z.string().min(1),
  desc: z.string(),
  type: ShopItemTypeSchema,
  typeName: z.string().min(1),
  amount: z.number().int().positive(),
  priceDust: z.number().int().positive(),
  stockType: StockTypeSchema,
  stockText: z.string().min(1),
  perUserLimit: z.number().int().nonnegative(),
  boughtCount: z.number().int().nonnegative(),
  enabled: z.boolean(),
})
export type ShopItem = z.infer<typeof ShopItemSchema>

export const ShopListSchema = z.object({
  list: z.array(ShopItemSchema),
})
export type ShopList = z.infer<typeof ShopListSchema>

/** U23 兑换（幂等） */
export const RedeemRequestSchema = z.object({
  itemId: zId,
  quantity: z.number().int().min(1).max(99).default(1),
  requestId: z.string().min(8),
})
export type RedeemRequest = z.infer<typeof RedeemRequestSchema>

export const RedeemResultSchema = z.object({
  orderNo: z.string().min(1),
  itemId: zId,
  quantity: z.number().int().positive(),
  priceDustTotal: z.number().int().nonnegative(),
  currency: z.object({ dust: z.number().int().nonnegative() }),
  item: z.object({
    itemId: zId,
    name: z.string().min(1),
    amount: z.number().int().nonnegative(),
    count: z.number().int().nonnegative(),
  }),
})
export type RedeemResult = z.infer<typeof RedeemResultSchema>
