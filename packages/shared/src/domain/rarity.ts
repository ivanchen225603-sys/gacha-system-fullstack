/**
 * 稀有度纯函数：排序、比较、显示名、表现时长。
 * 业务组件只允许消费 `--rarity-2/3/4/5` 与这里返回的语义，不允许自造稀有度色。
 */
import { RARITY, RARITY_LABEL, type Rarity } from '../types/enums.js'

/** 数值越大越稀有 */
export function rarityRank(rarity: Rarity): number {
  return rarity
}

/** a 比 b 稀有 → 正数；相等 → 0 */
export function compareRarity(a: Rarity, b: Rarity): number {
  return rarityRank(a) - rarityRank(b)
}

export function isAtLeast(rarity: Rarity, min: Rarity): boolean {
  return rarity >= min
}

export function maxRarity(items: readonly Rarity[]): Rarity {
  let best: Rarity = RARITY.N
  for (const item of items) if (item > best) best = item
  return best
}

/** N / R / SR / SSR */
export function rarityLabel(rarity: Rarity): string {
  return RARITY_LABEL[rarity] ?? 'R'
}

/** 星级点阵用（2~5 个 ★） */
export function rarityStars(rarity: Rarity): string {
  return '★'.repeat(rarity)
}

/** 表现等级（ms）：对齐 `card.rarity_effect` 与揭示节奏 */
export function rarityEffectMs(rarity: Rarity): number {
  if (rarity >= RARITY.SSR) return 900
  if (rarity >= RARITY.SR) return 550
  if (rarity >= RARITY.R) return 320
  return 240
}

/** CSS 变量名（只返回变量引用，不返回色值） */
export function rarityColorVar(rarity: Rarity): string {
  return `var(--rarity-${rarity})`
}

export function rarityBgVar(rarity: Rarity): string {
  return `var(--rarity-${rarity}-bg)`
}
