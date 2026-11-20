/**
 * 枚举与常量（三端、后台共用；数值口径与 01 §3 的数据库字段一致）。
 */
import { z } from 'zod'

/** 稀有度：2=N / 3=R / 4=SR / 5=SSR（对齐原型 D6；2 为后续补充档） */
export const RaritySchema = z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
export type Rarity = z.infer<typeof RaritySchema>
export const RARITY = { N: 2, R: 3, SR: 4, SSR: 5 } as const
export const RARITY_LABEL: Record<Rarity, string> = { 2: 'N', 3: 'R', 4: 'SR', 5: 'SSR' }

/** 卡池类型：1 常驻 / 2 限定 / 3 新手 / 4 活动（01 §3.2 `card_pool.type`） */
export const PoolTypeSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
export type PoolType = z.infer<typeof PoolTypeSchema>
export const POOL_TYPE_LABEL: Record<PoolType, string> = {
  1: '常驻',
  2: '限定',
  3: '新手',
  4: '活动',
}

/** 卡池配置状态：0 草稿 / 1 灰度 / 2 上线 / 3 下线 / 4 归档 */
export const PoolStatusSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])
export type PoolStatus = z.infer<typeof PoolStatusSchema>

/**
 * 卡池展示态：**由时间窗 + total_limit 派生，不落库**（01 §3.2 派生规则）。
 * on 在售 / upcoming 预告 / ended 已结束 / closed 已关闭（总次数用尽）
 */
export const PoolDisplayStatusSchema = z.enum(['on', 'upcoming', 'ended', 'closed'])
export type PoolDisplayStatus = z.infer<typeof PoolDisplayStatusSchema>
export const POOL_DISPLAY_LABEL: Record<PoolDisplayStatus, string> = {
  on: '在售',
  upcoming: '预告',
  ended: '已结束',
  closed: '已关闭',
}

/** 支付方式：1 免费 / 2 抽卡券 / 3 钻石（01 §4.6 固定优先级 free > ticket > diamond） */
export const PayTypeSchema = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type PayType = z.infer<typeof PayTypeSchema>
export const PAY_TYPE = { FREE: 1, TICKET: 2, DIAMOND: 3 } as const
export const PAY_TYPE_LABEL: Record<PayType, string> = { 1: '免费次数', 2: '抽卡券', 3: '钻石' }

/** 币种：1 钻石 / 2 抽卡券 / 3 星尘（01 §3.3 `user_currency_log.currency`） */
export const CurrencyTypeSchema = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type CurrencyType = z.infer<typeof CurrencyTypeSchema>
export const CURRENCY = { DIAMOND: 1, TICKET: 2, DUST: 3 } as const
export const CURRENCY_LABEL: Record<CurrencyType, string> = { 1: '钻石', 2: '抽卡券', 3: '星尘' }

/**
 * 保底触发类型：0 无 / 1 软保 / 2 硬保 / 3 大保底 / 4 间隔保底（01 §3.3 `draw_record.pity_type`）
 *
 * ★ 4 号的语义是「每 N 抽必出 ≥SR（**跨抽口径**）」——`TEN_PULL` 这个名字是历史遗留
 *   （DB 值 4 不变，注释与文案已改为间隔保底）；它由 `pity.sinceLastSrAbove + 1 >= srInterval`
 *   触发，因此单抽与十连都可能命中，不是"十连专属"。
 */
export const PityTypeSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])
export type PityType = z.infer<typeof PityTypeSchema>
export const PITY_TYPE = {
  NONE: 0,
  SOFT: 1,
  HARD: 2,
  UP_GUARANTEE: 3,
  /** 间隔保底：每 N 抽必出 ≥SR（跨抽口径，值 4 为 DB 历史值，勿改） */
  TEN_PULL: 4,
} as const

/** 卡牌 style：7 种模板（01 §3.2 `card.style`） */
export const CardStyleSchema = z.enum([
  'silver',
  'bronze',
  'gold',
  'sea',
  'god',
  'goddess',
  'hades',
])
export type CardStyle = z.infer<typeof CardStyleSchema>

/** 公告类型：1 版本 / 2 公告 / 3 活动 / 4 合规（01 §3.4.4） */
export const AnnouncementTypeSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])
export type AnnouncementType = z.infer<typeof AnnouncementTypeSchema>
export const ANNOUNCEMENT_TYPE_LABEL: Record<AnnouncementType, string> = {
  1: '版本',
  2: '公告',
  3: '活动',
  4: '合规',
}

/** 任务分组：每日 / 成长（01 §3.4.2 `task_def.group_name`） */
export const TaskGroupSchema = z.enum(['daily', 'growth'])
export type TaskGroup = z.infer<typeof TaskGroupSchema>
export const TASK_GROUP_LABEL: Record<TaskGroup, string> = { daily: '每日', growth: '成长' }

/** 任务奖励类型：1 抽卡券 / 2 星尘 / 3 钻石 */
export const RewardTypeSchema = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type RewardType = z.infer<typeof RewardTypeSchema>

/** 任务按钮行为（对齐原型 `task_def.action`） */
export const TaskActionSchema = z.enum([
  'claim',
  'goto-home',
  'goto-odds',
  'goto-gallery',
  'goto-history',
])
export type TaskAction = z.infer<typeof TaskActionSchema>

/** 商店库存类型：1 不限 / 2 每账号限 N / 3 未开放（01 §3.4.3 `shop_item.stock_type`） */
export const StockTypeSchema = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type StockType = z.infer<typeof StockTypeSchema>

/** 商店商品类型：1 抽卡券 / 2 徽章 / 3 自选卡 / 4 头像框皮肤 */
export const ShopItemTypeSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])
export type ShopItemType = z.infer<typeof ShopItemTypeSchema>

/** 实名状态：none / pending / verified（01 §5.2.6 U27） */
export const RealnameStatusSchema = z.enum(['none', 'pending', 'verified'])
export type RealnameStatus = z.infer<typeof RealnameStatusSchema>

/** 抽卡请求状态（U08：DONE | PENDING | FAILED） */
export const DrawRequestStateSchema = z.enum(['DONE', 'PENDING', 'FAILED'])
export type DrawRequestState = z.infer<typeof DrawRequestStateSchema>
