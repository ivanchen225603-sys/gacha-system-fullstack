/**
 * 游戏静态配置的**唯一数据源**。
 *
 * 为什么单独成包（而不是留在 `api-mock` 里）：
 *   这些 JSON 是**业务配置**（等价于服务端 `card` / `card_pool` / `guarantee_rule` /
 *   `shop_item` / `task_def` / `announcement` 表的数据），不是"mock 专用假数据"。
 *   前端 mock 与后端服务端必须读同一份，否则"前端能抽、后端抽不出"这类漂移
 *   会在联调时才暴露。放在独立包里，服务端依赖它不丢人，mock 依赖它也合理。
 *
 * 注意：本包**只放数据与索引函数**，不放任何业务逻辑 ——
 *   抽卡判定在 `@aichar/shared/domain`，接口契约在 `@aichar/shared/schema`。
 */
import type { CardConfig, PoolConfig } from '@aichar/shared/domain'
import type { CardStyle, Rarity } from '@aichar/shared/types'
import cardsJson from '../data/cards.json'
import poolsJson from '../data/pools.json'
import rulesJson from '../data/rules.json'
import tasksJson from '../data/tasks.json'
import shopJson from '../data/shop.json'
import announcementsJson from '../data/announcements.json'
import faqJson from '../data/faq.json'
import themesJson from '../data/themes.json'

export interface CardFixture extends CardConfig {
  code: string
  isLimited: boolean
  totalStock: number
}

export interface PoolFixture extends PoolConfig {
  type: 1 | 2 | 3 | 4
  status: number
  startAt: number | null
  endAt: number | null
  shareWith: string
  tagline: string
  desc: string
  costType: 1 | 2
  sortWeight: number
  coverUrl: string
}

export interface RulesFixture {
  ruleVersion: string
  algorithmVersion: string
  effectiveAt: number
  timezone: string
  scope: string
  hardPity: { rarity: Rarity; atDraw: number }
  softPity: { rarity: Rarity; startAt: number; stepPerDraw: number }
  upGuarantee: { enabled: boolean; upRarity: Rarity; afterMissCount: number }
  tenPullRule: { minRarity: Rarity; count: number }
  upRate: number
  baseRate5: number
  baseRate4: number
  /** R（3 星）基础概率；N 档为剩下的部分（1 - 5 - 4 - 3） */
  baseRate3: number
  /** N（2 星）基础概率；仅作对账参考，轮盘里由前几档挤压得出 */
  baseRate2: number
  rarityRates: Array<{
    rarity: Rarity
    label: string
    baseRate: number
    comprehensiveRate: number
    pityNote: string
  }>
  convertTable: Record<string, { diamond: number; dust: number }>
  guaranteeText: string[]
  inheritanceNote: string
  softText: string
  upShareText: string
  shareText: string
  simulation: { sampleSize: number; simulatedAt: number; ci95: string }
  warnThresholds: number[]
  warnCopy: Record<
    string,
    {
      level: number
      title: string
      desc: string
      actions: Array<{
        key: 'stats' | 'rest' | 'continue'
        label: string
        type: 'primary' | 'ghost' | 'danger'
      }>
    }
  >
}

export interface TaskFixture {
  id: string
  code: string
  group: 'daily' | 'growth'
  groupLabel: string
  name: string
  desc: string
  rewardType: 1 | 2 | 3
  rewardAmount: number
  rewardText: string
  triggerType: number
  targetValue: number
  action: 'claim' | 'goto-home' | 'goto-odds' | 'goto-gallery' | 'goto-history'
  resetCycle: number
  sortWeight: number
  enabled: boolean
}

export interface ShopFixture {
  id: string
  code: string
  name: string
  desc: string
  type: 1 | 2 | 3 | 4
  typeName: string
  amount: number
  priceDust: number
  stockType: 1 | 2 | 3
  stockText: string
  perUserLimit: number
  enabled: boolean
  sortWeight: number
}

export interface AnnouncementFixture {
  id: string
  type: 1 | 2 | 3 | 4
  typeName: string
  title: string
  summary: string
  body: Array<
    | { type: 'h'; text: string }
    | { type: 'p'; text: string }
    | { type: 'ul'; items: string[] }
    | { type: 'kv'; rows: Array<{ k: string; v: string }> }
  >
  pin: boolean
  publishAt: number
  expireAt: number | null
  version: string
  status: number
}

export interface FaqFixture {
  id: string
  q: string
  a: string
  order: number
  category: string
}

export interface ThemeFixture {
  id: string
  name: string
  desc: string
  swatches: string[]
}

export const CARDS = cardsJson as unknown as CardFixture[]
export const POOLS = poolsJson as unknown as PoolFixture[]
export const RULES = rulesJson as unknown as RulesFixture
export const TASKS = tasksJson as unknown as TaskFixture[]
export const SHOP = shopJson as unknown as ShopFixture[]
export const ANNOUNCEMENTS = announcementsJson as unknown as AnnouncementFixture[]
export const FAQ = faqJson as unknown as FaqFixture[]
export const THEMES = themesJson as unknown as ThemeFixture[]

const cardIndex = new Map<string, CardFixture>(CARDS.map((card) => [card.id, card]))
const poolIndex = new Map<string, PoolFixture>(POOLS.map((pool) => [pool.id, pool]))
const poolByCode = new Map<string, PoolFixture>(POOLS.map((pool) => [pool.code, pool]))

export function findCard(cardId: string): CardFixture | undefined {
  return cardIndex.get(cardId)
}

/** 找不到就抛错：配置缺失属于"配置错误"，静默兜底会掩盖问题 */
export function requireCard(cardId: string): CardFixture {
  const card = cardIndex.get(cardId)
  if (!card) throw new Error(`[config] 卡牌不存在：${cardId}`)
  return card
}

export function findPool(poolId: string): PoolFixture | undefined {
  return poolIndex.get(poolId) ?? poolByCode.get(poolId)
}

export function requirePool(poolId: string): PoolFixture {
  const pool = findPool(poolId)
  if (!pool) throw new Error(`[config] 卡池不存在：${poolId}`)
  return pool
}

/** 全部卡牌（图鉴分母用） */
export const ALL_CARD_IDS = CARDS.map((card) => card.id)

export type { CardStyle }
