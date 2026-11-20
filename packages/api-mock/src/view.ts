/**
 * handler 与 DTO 之间的转换层（"服务端翻译"职责）。
 *
 * 关键原则（01 §4.4 / §6.5.1）：
 *  - 展示态、文案、支付能力**全部由服务端决定**，前端零计算；
 *  - 这里的每个函数都只做"配置 → DTO"的确定性映射，不读时间以外的外部状态。
 */
import {
  DEFAULT_PITY_RULE,
  toDrawPity as toDrawPityPure,
} from '@aichar/shared/domain'
import type { PityRule, PityState, RolledDraw } from '@aichar/shared/domain'
import type {
  DrawPity,
  DrawnCard,
  PoolDetail,
  PoolSummary,
  PityProgress,
  WalletSnapshot,
} from '@aichar/shared/schema'
import type { PoolDisplayStatus } from '@aichar/shared/types'
import { POOL_TYPE_LABEL, RARITY } from '@aichar/shared/types'
import { getStore, ensurePity, setPity } from './store.js'
import { POOLS, RULES, requireCard, type PoolFixture } from './fixtures/index.js'

/** 首版保底规则（来自 fixtures/rules.json，与 DEFAULT_PITY_RULE 保持一致） */
export const RULE: PityRule = {
  ...DEFAULT_PITY_RULE,
  ruleVersion: RULES.ruleVersion,
  hardRarity: RULES.hardPity.rarity,
  hardAt: RULES.hardPity.atDraw,
  softRarity: RULES.softPity.rarity,
  softStartAt: RULES.softPity.startAt,
  stepPerDraw: RULES.softPity.stepPerDraw,
  baseRate5: RULES.baseRate5,
  baseRate4: RULES.baseRate4,
  baseRate3: RULES.baseRate3,
  // fixtures 里的 `tenPullRule` 是原型遗留命名，语义已明确为"间隔保底"：
  //   minRarity（4）→ srIntervalMinRarity；周期由 DEFAULT_PITY_RULE.srInterval = 10 提供
  srIntervalMinRarity: RULES.tenPullRule.minRarity,
  upRate: RULES.upRate,
  upMissThreshold: RULES.upGuarantee.afterMissCount,
}

export const POOL_CONFIGS = POOLS.map((pool) => ({
  id: pool.id,
  code: pool.code,
  name: pool.name,
  pityGroup: pool.pityGroup,
  totalLimit: pool.totalLimit,
  dailyLimit: pool.dailyLimit,
  hasFree: pool.hasFree,
  hasUp: pool.hasUp,
  costSingle: pool.costSingle,
  costTen: pool.costTen,
  ruleVersion: pool.ruleVersion,
  up5: pool.up5,
  up4: pool.up4,
  off5: pool.off5,
  pool5: pool.pool5,
  pool4: pool.pool4,
  pool3: pool.pool3,
  pool2: pool.pool2 ?? [],
}))

export function now(): number {
  return Date.now()
}

/** 卡池展示态：由时间窗 + total_limit 派生，不落库（01 §3.2） */
export function poolDisplayStatus(pool: PoolFixture, usedCount: number, at = now()): PoolDisplayStatus {
  if (pool.totalLimit > 0 && usedCount >= pool.totalLimit) return 'closed'
  if (pool.startAt !== null && at < pool.startAt) return 'upcoming'
  if (pool.endAt !== null && at >= pool.endAt) return 'ended'
  return 'on'
}

export function remainSeconds(endAt: number | null, at = now()): number {
  if (!endAt) return 0
  return Math.max(0, Math.floor((endAt - at) / 1000))
}

export function toPoolSummary(pool: PoolFixture, at = now()): PoolSummary {
  const pity = pityOf(pool)
  return {
    id: pool.id,
    code: pool.code,
    name: pool.name,
    type: pool.type,
    typeLabel: POOL_TYPE_LABEL[pool.type],
    displayStatus: poolDisplayStatus(pool, pity.usedCount, at),
    startAt: pool.startAt,
    endAt: pool.endAt,
    remainSeconds: remainSeconds(pool.endAt, at),
    hasFreeDraw: pool.hasFree,
    totalLimit: pool.totalLimit,
    usedCount: pity.usedCount,
    pityGroup: pool.pityGroup,
    shareWith: pool.shareWith,
    tagline: pool.tagline,
    coverUrl: pool.coverUrl,
    upPreview: [...pool.up5, ...pool.up4].slice(0, 3).map((cardId) => {
      const card = requireCard(cardId)
      return { cardId: card.id, name: card.name, rarity: card.rarity, thumbUrl: card.thumbUrl }
    }),
  }
}

/** 取（必要时创建）某池所属保底组的状态，并把 totalLimit 同步为卡池配置 */
export function pityOf(pool: PoolFixture): PityState {
  const state = ensurePity(POOL_CONFIGS, pool.pityGroup)
  if (state.totalLimit !== pool.totalLimit) {
    const synced: PityState = {
      ...state,
      totalLimit: pool.totalLimit,
      closed: pool.totalLimit > 0 ? state.usedCount >= pool.totalLimit : false,
    }
    setPity(pool.pityGroup, synced)
    return synced
  }
  return state
}

export function toPityProgress(pool: PoolFixture): PityProgress {
  const pity = pityOf(pool)
  return {
    pityGroup: pity.pityGroup,
    poolId: pool.id,
    totalDrawCount: pity.totalDrawCount,
    sinceLastSsr: pity.sinceLastSsr,
    hardAt: RULE.hardAt,
    softStartAt: RULE.softStartAt,
    softActive: pity.sinceLastSsr + 1 >= RULE.softStartAt,
    upReady: pity.upMissCount >= RULE.upMissThreshold,
    upMissCount: pity.upMissCount,
    usedCount: pity.usedCount,
    totalLimit: pity.totalLimit,
    closed: pity.closed,
    sinceLastSrAbove: pity.sinceLastSrAbove,
    srInterval: RULE.srInterval,
    srIntervalMinRarity: RULE.srIntervalMinRarity,
  }
}

export function toDrawPity(pity: PityState): DrawPity {
  return toDrawPityPure(pity, RULE)
}

export function currencySnapshot(): WalletSnapshot {
  const { wallet } = getStore()
  return {
    diamond: wallet.diamond,
    ticket: wallet.ticket,
    dust: wallet.dust,
    freeToday: wallet.freeToday,
  }
}

export function toPoolDetail(pool: PoolFixture): PoolDetail {
  const pity = pityOf(pool)
  const toUpCard = (cardId: string, rarity: 4 | 5) => {
    const card = requireCard(cardId)
    return {
      cardId: card.id,
      name: card.name,
      rarity,
      weight: 1,
      rate: rarity === RARITY.SSR ? RULES.upRate / Math.max(1, pool.up5.length) : RULES.upRate / Math.max(1, pool.up4.length),
    }
  }
  return {
    pool: toPoolSummary(pool),
    costType: pool.costType,
    costSingle: pool.costSingle,
    costTen: pool.costTen,
    schedule: {
      startAt: pool.startAt,
      endAt: pool.endAt,
      timezone: RULES.timezone,
      isVisibleBefore: pool.type !== 3,
    },
    up5: pool.up5.map((id) => toUpCard(id, 5)),
    up4: pool.up4.map((id) => toUpCard(id, 4)),
    pityProgress: toPityProgress(pool),
    hasFree: pool.hasFree,
    freeToday: getStore().wallet.freeToday,
    totalLimit: pool.totalLimit,
    usedCount: pity.usedCount,
    ruleVersion: pool.ruleVersion,
    desc: pool.desc,
  }
}

/** 抽卡判定结果 → DTO（补上卡牌静态信息；这里也是"服务端翻译"的一部分） */
export function toDrawnCard(draw: RolledDraw, seq: number, isNew: boolean): DrawnCard {
  const card = requireCard(draw.cardId)
  return {
    seq,
    cardId: card.id,
    name: card.name,
    title: card.title,
    rarity: draw.rarity,
    isUp: draw.isUp,
    isNew,
    isPityTriggered: draw.isPityTriggered,
    pityType: draw.pityType,
    style: card.style,
    color: card.color,
    tagline: card.tagline,
    rarityEffect: card.rarityEffect,
    imageUrl: card.imageUrl,
    thumbUrl: card.thumbUrl,
  }
}

/** `SSR:1,SR:2,R:3,N:4`（列表页免 JOIN 的摘要口径） */
export function raritySummary(cards: readonly DrawnCard[]): string {
  const count = { 2: 0, 3: 0, 4: 0, 5: 0 } as Record<number, number>
  for (const card of cards) count[card.rarity] = (count[card.rarity] ?? 0) + 1
  const parts = [`SSR:${count[5]}`, `SR:${count[4]}`, `R:${count[3]}`]
  if (count[2] > 0) parts.push(`N:${count[2]}`)
  return parts.join(',')
}
