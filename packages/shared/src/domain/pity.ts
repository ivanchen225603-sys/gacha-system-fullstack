/**
 * 保底状态机纯函数（01 §4.1 / §4.2 的 TypeScript 落地）。
 *
 * 四条语义边界（极易写错，逐条钉死）：
 *   1. `usedCount` 对齐 `card_pool.total_limit`（新手池 50），达到即 `closed=true`；
 *   2. `upMissCount` **只对 5 星生效**：4 星歪了不会产生"下次必 UP"；
 *   3. `sinceLastSrAbove` 是**跨抽持久化**的"距上次 ≥SR"计数，单抽与十连共用一套口径
 *      （每 `srInterval` 抽必出 ≥SR，公示里写的"每 10 次必出 SR 及以上"就是它）；
 *   4. 所有计数都随**最终 rarity**（含间隔保底抬升后的值）推进，不存在"抽完回改"。
 */
import { PITY_TYPE, RARITY, type PityType, type Rarity } from '../types/enums.js'
import type { PityRule, PityState } from './types.js'

export function createPityState(pityGroup: string, totalLimit = 0): PityState {
  return {
    pityGroup,
    totalDrawCount: 0,
    usedCount: 0,
    sinceLastSsr: 0,
    sinceLastSrAbove: 0,
    softPityCounter: 0,
    upMissCount: 0,
    lastSsrCardId: null,
    closed: false,
    totalLimit,
  }
}

/**
 * 本次抽卡的 5 星概率（含软保底爬升）。
 * 口径与原型 `gacha.js` 的 `chance5(pity.count + 1)` 一致：
 * 第 74 抽起每抽 +6 个百分点，命中硬保底抽数时为 100%。
 *
 * @param sinceLastSsr 本次抽卡**之前**已垫的抽数
 */
export function chance5(sinceLastSsr: number, rule: PityRule): number {
  const nextIndex = sinceLastSsr + 1
  if (nextIndex >= rule.hardAt) return 1
  if (nextIndex >= rule.softStartAt) {
    const stepCount = nextIndex - (rule.softStartAt - 1)
    return Math.min(1, rule.baseRate5 + stepCount * rule.stepPerDraw)
  }
  return rule.baseRate5
}

/** 是否已进入软保底区间（展示口径：01 §4.4 `sinceLastSsr >= softStartAt`） */
export function isSoftActive(pity: PityState, rule: PityRule): boolean {
  // 下一抽即为第 (sinceLastSsr + 1) 抽；第 74 抽起进入软保底，故用 +1 判断
  return pity.sinceLastSsr + 1 >= rule.softStartAt
}

/** 距硬保底还差多少抽 */
export function computeLeftToHard(pity: PityState, rule: PityRule): number {
  return Math.max(0, rule.hardAt - pity.sinceLastSsr)
}

/**
 * 本抽是否会被"间隔保底"强制抬升到 ≥ `srIntervalMinRarity`。
 *
 * 判定用"本抽是第几抽"（`sinceLastSrAbove + 1`），与批次形态无关 ——
 * 单抽连垫 9 次后第 10 次必然触发；十连里也一样（第 10 抽时计数自然到 10）。
 */
export function isIntervalDue(pity: PityState, rule: PityRule): boolean {
  return pity.sinceLastSrAbove + 1 >= rule.srInterval
}

/** 距间隔保底还差多少抽（展示口径，≥0） */
export function computeLeftToSrAbove(pity: PityState, rule: PityRule): number {
  return Math.max(0, rule.srInterval - pity.sinceLastSrAbove)
}

/** 大保底是否就绪（下次 5 星必为 UP） */
export function upReady(pity: PityState, rule: PityRule): boolean {
  return pity.upMissCount >= rule.upMissThreshold
}

/** 总次数是否已用尽（新手池 50 抽 → 永久关闭） */
export function isClosed(pity: PityState, totalLimit: number): boolean {
  if (totalLimit <= 0) return false
  return pity.usedCount >= totalLimit
}

/**
 * 推进保底状态（返回新对象，不改入参）。
 * 顺序固定：先 usedCount/closed，再按最终 rarity 分支。
 */
export function advancePity(
  pity: PityState,
  outcome: { rarity: Rarity; isUp: boolean; cardId: string },
  rule: PityRule,
): PityState {
  const totalLimit = pity.totalLimit
  const usedCount = pity.usedCount + 1
  const totalDrawCount = pity.totalDrawCount + 1

  let sinceLastSsr = pity.sinceLastSsr
  let softPityCounter = pity.softPityCounter
  let upMissCount = pity.upMissCount
  let lastSsrCardId = pity.lastSsrCardId

  // ★ 间隔保底计数：只看最终 rarity（含被抬升后的值），≥SR 即归零
  const sinceLastSrAbove = outcome.rarity >= rule.srIntervalMinRarity ? 0 : pity.sinceLastSrAbove + 1

  if (outcome.rarity >= rule.hardRarity) {
    sinceLastSsr = 0
    softPityCounter = 0
    lastSsrCardId = outcome.cardId
    // ★ 只对目标稀有度（5 星）计 UP 歪；4 星永远不进这个分支
    upMissCount = outcome.isUp ? 0 : upMissCount + 1
  } else {
    sinceLastSsr += 1
    if (sinceLastSsr >= rule.softStartAt) softPityCounter += 1
  }

  return {
    ...pity,
    totalDrawCount,
    usedCount,
    sinceLastSsr,
    sinceLastSrAbove,
    softPityCounter,
    upMissCount,
    lastSsrCardId,
    closed: isClosed({ ...pity, usedCount }, totalLimit),
  }
}

/** 对外展示用的保底进度（01 §4.4：数据由服务端算，前端只渲染） */
export function toDrawPity(pity: PityState, rule: PityRule) {
  return {
    pityGroup: pity.pityGroup,
    sinceLastSsr: pity.sinceLastSsr,
    hardAt: rule.hardAt,
    softStartAt: rule.softStartAt,
    softActive: isSoftActive(pity, rule),
    upReady: upReady(pity, rule),
    usedCount: pity.usedCount,
    totalLimit: pity.totalLimit,
    closed: pity.closed,
    /** 间隔保底（每 10 抽必出 SR 及以上）的进度，UI 的 PityBar 直接渲染 */
    sinceLastSrAbove: pity.sinceLastSrAbove,
    srInterval: rule.srInterval,
    srIntervalMinRarity: rule.srIntervalMinRarity,
  }
}

/** 单抽的保底触发类型判定（避免在 drawRule 里散落魔法数字） */
export function resolvePityType(options: {
  isHard: boolean
  isUpGuarantee: boolean
  isSoftWindowHit: boolean
  isIntervalConstraint: boolean
}): PityType {
  if (options.isIntervalConstraint) return PITY_TYPE.TEN_PULL
  if (options.isUpGuarantee) return PITY_TYPE.UP_GUARANTEE
  if (options.isHard) return PITY_TYPE.HARD
  if (options.isSoftWindowHit) return PITY_TYPE.SOFT
  return PITY_TYPE.NONE
}

/** 默认首版规则（与 fixtures/rules.json 一致，供测试与单测直接引用） */
export const DEFAULT_PITY_RULE: PityRule = {
  ruleVersion: 'RULE-2026-11-01-v1.2',
  hardRarity: RARITY.SSR,
  hardAt: 90,
  softRarity: RARITY.SSR,
  softStartAt: 74,
  stepPerDraw: 0.06,
  baseRate5: 0.006,
  baseRate4: 0.051,
  baseRate3: 0.243,
  // ★ 公示口径「每 10 次必出 SR 及以上」——写在规则里，不在代码里写魔法数字 10
  srInterval: 10,
  srIntervalMinRarity: RARITY.SR,
  upRate: 0.5,
  upMissThreshold: 1,
}
