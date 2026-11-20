/**
 * 抽卡判定纯函数（01 §4.1 的"组合生效顺序"，逐步骤实现）。
 *
 * ★ 工程红线（01 §2.5.1）：**保底约束是"该抽稀有度判定阶段的约束"，不是抽完后的改写**。
 *   所以下面的顺序严格是：硬保底 → 动态权重轮盘 → 间隔保底约束 → UP 判定 → 推进状态。
 *   本文件里不存在任何 `results[i].rarity = x` 形态的事后回改。
 *
 * ★ 间隔保底（原「十连保底」）是**跨抽口径**：判据是 `pity.sinceLastSrAbove + 1 >= rule.srInterval`，
 *   与本次请求是单抽还是十连无关。原型 `gacha.js` 的 `nextSince4 >= 10` 就是这个语义，
 *   之前被误简化成"批次内第 10 抽"，导致单抽玩家永远不触发、公示失真（已修复）。
 *
 * 本文件是纯函数集合：不读写 store、不产生副作用、不使用 `Math.random()`。
 */
import { PITY_TYPE, RARITY, type PityType, type Rarity } from '../types/enums.js'
import { advancePity, chance5, isIntervalDue, upReady } from './pity.js'
import type { PoolConfig, PityRule, PityState, RolledDraw } from './types.js'
import type { Rng } from './rng.js'

export interface RollContext {
  pool: PoolConfig
  pity: PityState
  rule: PityRule
  rng: Rng
  /** 批次内序号，1-based（仅用于范围校验与审计，不参与保底判定） */
  index: number
  times: 1 | 10
}

export interface RarityDecision {
  rarity: Rarity
  chance5AtDraw: number
  isHard: boolean
  /** 是否由软保底爬升命中（用于 pity_type=1 的标注） */
  isSoftWindowHit: boolean
  /** 是否触发了间隔保底分支（pity_type=4） */
  intervalConstrained: boolean
}

/**
 * 步骤 1~4：稀有度判定（硬保底 → 动态权重轮盘 → 间隔保底约束）。
 * 约束抬升后的 rarity 才是"最终 rarity"，后续 UP 判定与状态推进都用它。
 */
export function rollRarity(ctx: RollContext): RarityDecision {
  const { pity, rule, rng } = ctx
  const nextIndex = pity.sinceLastSsr + 1

  let rarity: Rarity
  let isHard = false
  const p5 = chance5(pity.sinceLastSsr, rule)

  // 1) 硬保底：跳过轮盘
  if (nextIndex >= rule.hardAt) {
    rarity = rule.hardRarity
    isHard = true
  } else {
    // 2) 动态权重（软保底已并入 chance5）；3) 轮盘抽样
    // 软保底抬升 p5 时，从低稀有度（N → R）依次挤压，避免 p5+p4>1 时越界
    const p4 = rule.baseRate4
    const p3 = rule.baseRate3
    const roll = rng.next()
    if (roll < p5) rarity = RARITY.SSR
    else if (roll < Math.min(1, p5 + p4)) rarity = RARITY.SR
    else if (roll < Math.min(1, p5 + p4 + p3)) rarity = RARITY.R
    else rarity = RARITY.N
  }

  // 4) ★ 间隔保底约束（跨抽口径，单抽与十连共用；十连第 10 抽自然满足）
  const constrained = isIntervalDue(pity, rule)
  if (constrained) {
    rarity = applyIntervalConstraint(rarity, rule)
  }

  const isSoftWindowHit =
    rarity >= RARITY.SSR && !isHard && p5 > rule.baseRate5 && nextIndex >= rule.softStartAt

  return { rarity, chance5AtDraw: p5, isHard, isSoftWindowHit, intervalConstrained: constrained }
}

/**
 * 间隔保底约束的单一实现：只做 `max(抽样值, minRarity)`。
 * 注意它**只抬高本抽的判定结果**，不读取也不修改任何历史结果。
 */
export function applyIntervalConstraint(rarity: Rarity, rule: PityRule): Rarity {
  return rarity >= rule.srIntervalMinRarity ? rarity : rule.srIntervalMinRarity
}

/** 4 星 UP 组抽样（无大保底：歪了就是歪了，不产生"下次必中"） */
export function pickUp4(pool: PoolConfig, rng: Rng, rule: PityRule): string | null {
  if (!pool.up4.length) return null
  const hitUp = rng.next() < rule.upRate
  if (!hitUp) return null
  return rng.pick(pool.up4)
}

/** 5 星选卡：大保底就绪 → 必 UP；否则按 upRate 判定，歪了从 off5 取 */
export function pickUp5(
  pool: PoolConfig,
  pity: PityState,
  rng: Rng,
  rule: PityRule,
): { cardId: string; isUp: boolean; wasGuaranteed: boolean } {
  if (!pool.hasUp || pool.up5.length === 0) {
    const cardId = rng.pick(pool.pool5) ?? pool.pool5[0] ?? ''
    return { cardId, isUp: false, wasGuaranteed: false }
  }

  const guaranteed = upReady(pity, rule)
  const hitUp = guaranteed || rng.next() < rule.upRate
  if (hitUp) {
    const cardId = rng.pick(pool.up5) ?? pool.up5[0] ?? ''
    return { cardId, isUp: true, wasGuaranteed: guaranteed }
  }
  const offPool = pool.off5.length ? pool.off5 : pool.pool5
  const cardId = rng.pick(offPool) ?? offPool[0] ?? ''
  return { cardId, isUp: false, wasGuaranteed: false }
}

/**
 * 单抽：稀有度 → UP 判定 → 卡牌选择 → 状态推进。
 */
export function rollOne(ctx: RollContext): {
  draw: RolledDraw
  pity: PityState
  decision: RarityDecision
} {
  const { pool, pity, rule, rng, index, times } = ctx

  // 参数仅用于范围校验（index 必须落在批次范围内）
  if (index < 1 || index > times) {
    throw new Error(`rollOne: index ${index} 超出批次范围 1..${times}`)
  }

  const decision = rollRarity(ctx)

  let cardId = ''
  let isUp = false
  let pityType: PityType = PITY_TYPE.NONE

  if (decision.rarity >= RARITY.SSR) {
    const up5 = pickUp5(pool, pity, rng, rule)
    cardId = up5.cardId
    isUp = up5.isUp
    if (decision.intervalConstrained) pityType = PITY_TYPE.TEN_PULL
    else if (up5.wasGuaranteed) pityType = PITY_TYPE.UP_GUARANTEE
    else if (decision.isHard) pityType = PITY_TYPE.HARD
    else if (decision.isSoftWindowHit) pityType = PITY_TYPE.SOFT
  } else if (decision.rarity >= RARITY.SR) {
    // ★ 被间隔保底抬升出来的 4 星同样走 UP 判定（01 §4.1 表 3 第 ③ 条）
    const up4 = pickUp4(pool, rng, rule)
    if (up4) {
      cardId = up4
      isUp = true
    } else {
      cardId = rng.pick(pool.pool4) ?? pool.pool4[0] ?? ''
      isUp = false
    }
    if (decision.intervalConstrained) pityType = PITY_TYPE.TEN_PULL
  } else if (decision.rarity >= RARITY.R) {
    cardId = rng.pick(pool.pool3) ?? pool.pool3[0] ?? ''
    isUp = false
  } else {
    const nPool = pool.pool2.length ? pool.pool2 : pool.pool3
    cardId = rng.pick(nPool) ?? nPool[0] ?? ''
    isUp = false
  }

  const draw: RolledDraw = {
    cardId,
    rarity: decision.rarity,
    isUp,
    isPityTriggered: pityType !== PITY_TYPE.NONE,
    pityType,
    chance5AtDraw: decision.chance5AtDraw,
  }

  // 7) 推进状态——用**最终 rarity**（含约束抬升），且只推进一次
  const nextPity = advancePity(pity, { rarity: draw.rarity, isUp, cardId }, rule)

  return { draw, pity: nextPity, decision }
}

/**
 * 执行一次请求（单抽或十连）：逐抽判定，状态随抽推进。
 *
 * 返回值里的 `raritySeq` 是**不可变事实**（01 §2.5.1 红线 2）：审计重放逐抽比对它。
 * 它直接来自 `items.map(...)`，因此"抬升值"必然出现在序列里，不存在事后改写。
 */
export function rollTen(input: {
  pool: PoolConfig
  pity: PityState
  rule: PityRule
  rng: Rng
  times: 1 | 10
}): { items: RolledDraw[]; pity: PityState; raritySeq: Rarity[] } {
  const { pool, rule, rng, times } = input
  let pity = input.pity
  const items: RolledDraw[] = []

  for (let index = 1; index <= times; index += 1) {
    const result = rollOne({ pool, pity, rule, rng, index, times })
    pity = result.pity
    items.push(result.draw)
  }

  return { items, pity, raritySeq: items.map((item) => item.rarity) }
}

/**
 * 概率仿真（01 §4.5.1 Q2：公示概率必须由仿真验证，不能背书原型数字）。
 * 纯函数：同 seed 同结果，可直接跑在 CI 里。
 */
export function simulateDraws(input: {
  pool: PoolConfig
  rule: PityRule
  rng: Rng
  batches: number
  times?: 1 | 10
}): { totalDraws: number; ssr: number; sr: number; r: number; n: number; ssrRate: number; srRate: number; rRate: number; nRate: number } {
  const { pool, rule, rng, batches, times = 10 } = input
  let pity = createZeroPity(pool)
  let ssr = 0
  let sr = 0
  let r = 0
  let n = 0

  for (let b = 0; b < batches; b += 1) {
    const result = rollTen({ pool, pity, rule, rng, times })
    pity = result.pity
    for (const item of result.items) {
      if (item.rarity >= RARITY.SSR) ssr += 1
      else if (item.rarity >= RARITY.SR) sr += 1
      else if (item.rarity >= RARITY.R) r += 1
      else n += 1
    }
  }

  const totalDraws = batches * times
  return {
    totalDraws,
    ssr,
    sr,
    r,
    n,
    ssrRate: totalDraws ? ssr / totalDraws : 0,
    srRate: totalDraws ? sr / totalDraws : 0,
    rRate: totalDraws ? r / totalDraws : 0,
    nRate: totalDraws ? n / totalDraws : 0,
  }
}

function createZeroPity(pool: PoolConfig): PityState {
  return {
    pityGroup: pool.pityGroup,
    totalDrawCount: 0,
    usedCount: 0,
    sinceLastSsr: 0,
    sinceLastSrAbove: 0,
    softPityCounter: 0,
    upMissCount: 0,
    lastSsrCardId: null,
    closed: false,
    // 仿真不关心总次数上限：给 0 表示不限，避免新手池 50 抽把仿真截断
    totalLimit: 0,
  }
}
