/**
 * 重复卡转化收益（对齐原型 D6 / `DATA.CONVERT`）。
 * SSR 500 钻 / 20 星尘；SR 100 / 8；R 20 / 2；N 5 / 1。新卡不可转化。
 */
import { RARITY, type Rarity } from '../types/enums.js'

export interface ConvertGain {
  diamond: number
  dust: number
  isNew: boolean
}

/** 收益梯度（配置化：改这里等于改运营口径，需同步公示与后台配置） */
export const CONVERT_TABLE: Record<Rarity, { diamond: number; dust: number }> = {
  [RARITY.SSR]: { diamond: 500, dust: 20 },
  [RARITY.SR]: { diamond: 100, dust: 8 },
  [RARITY.R]: { diamond: 20, dust: 2 },
  [RARITY.N]: { diamond: 5, dust: 1 },
}

/**
 * 单张转化收益。
 * @param rarity 稀有度
 * @param isNew 是否首次获得（新卡不可转化，收益为 0，UI 置灰按钮）
 */
export function convertOf(rarity: Rarity, isNew: boolean): ConvertGain {
  if (isNew) return { diamond: 0, dust: 0, isNew: true }
  const table = CONVERT_TABLE[rarity] ?? CONVERT_TABLE[RARITY.R]
  return { diamond: table.diamond, dust: table.dust, isNew: false }
}

/**
 * 多张转化的总收益。
 * @param ownedCount 当前持有数量
 * @param convertCount 本次转化张数
 * 硬约束：`ownedCount - convertCount >= 1`（不能把唯一一张转掉，否则图鉴会变黑）
 */
export function convertTotal(
  rarity: Rarity,
  ownedCount: number,
  convertCount: number,
): { diamond: number; dust: number; convertible: boolean; maxConvertible: number } {
  const maxConvertible = Math.max(0, ownedCount - 1)
  const count = Math.max(0, Math.min(convertCount, maxConvertible))
  const one = convertOf(rarity, false)
  return {
    diamond: one.diamond * count,
    dust: one.dust * count,
    convertible: count > 0,
    maxConvertible,
  }
}
