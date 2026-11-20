/**
 * 间隔保底（每 N 抽必出 ≥SR）单测 —— 本轮唯一的正确性门禁。
 *
 * 覆盖团队复核提出的 4 条：
 *   ① 连续 9 次单抽无 4 星 → 第 10 次必 ≥SR（**单抽也生效**，这是之前的缺陷）
 *   ② 十连中途出了 4 星 → 计数归零，第 10 抽不再强制
 *   ③ 十连前 9 抽全 3 星 → 第 10 抽被抬升，且 `raritySeq[9]` 就是抬升值（不是事后改写）
 *   ④ 同一 seed 重放两次，`raritySeq` 与 cardId 完全一致
 *
 * 全部走 domain 纯函数，不依赖 mock/store，可单独在 CI 跑：
 *   pnpm --filter @aichar/shared test
 */
import { describe, expect, it } from 'vitest'
import { PITY_TYPE, RARITY, type Rarity } from '../../types/enums.js'
import { createRng, type Rng } from '../rng.js'
import { createPityState, DEFAULT_PITY_RULE } from '../pity.js'
import { rollOne, rollTen } from '../drawRule.js'
import type { PityRule, PoolConfig } from '../types.js'

// ---------------------------------------------------------------------------
// 测试夹具：一个最小可用的池配置（只放能触发各分支的卡牌，不依赖 fixtures/*.json）
// ---------------------------------------------------------------------------

const POOL: PoolConfig = {
  id: 'pool_test',
  code: 'TEST',
  name: '测试池',
  pityGroup: 'test_group',
  totalLimit: 0,
  dailyLimit: 0,
  hasFree: true,
  hasUp: true,
  costSingle: 160,
  costTen: 1600,
  ruleVersion: 'test',
  up5: ['c5_up'],
  up4: ['c4_up'],
  off5: ['c5_off'],
  pool5: ['c5_off'],
  pool4: ['c4_a', 'c4_b'],
  pool3: ['c3_a', 'c3_b'],
  pool2: ['c2_a'],
}

/** 关闭 4/5 星的自然出率，让"是否被强制抬升"成为唯一变量 */
function ruleWithNoNaturalSr(overrides: Partial<PityRule> = {}): PityRule {
  return { ...DEFAULT_PITY_RULE, baseRate5: 0, baseRate4: 0, baseRate3: 1, ...overrides }
}

/**
 * 脚本化 RNG：`next()` 按队列返回，队列耗尽后返回固定值。
 * 用它精确控制"第几抽是 4 星"，避免依赖 seed 碰运气。
 */
function scriptedRng(values: number[], fallback = 0.99): Rng {
  let cursor = 0
  let calls = 0
  const next = (): number => {
    calls += 1
    const value = cursor < values.length ? values[cursor] : fallback
    cursor += 1
    return value
  }
  return {
    next,
    nextInt(maxExclusive: number): number {
      if (maxExclusive <= 0) return 0
      return Math.min(maxExclusive - 1, Math.floor(next() * maxExclusive))
    },
    pick<T>(items: readonly T[]): T | null {
      if (!items || items.length === 0) return null
      return items[Math.floor(next() * items.length)] ?? null
    },
    get calls(): number {
      return calls
    },
  }
}

// ---------------------------------------------------------------------------
// ① 单抽也要触发间隔保底
// ---------------------------------------------------------------------------
describe('间隔保底 · 单抽口径', () => {
  it('连续 9 次单抽无 4 星后，第 10 次必出 ≥SR', () => {
    const rule = ruleWithNoNaturalSr()
    const rng = createRng(20261113)
    let pity = createPityState(POOL.pityGroup)

    const seq: Rarity[] = []
    for (let i = 1; i <= 10; i += 1) {
      const result = rollOne({ pool: POOL, pity, rule, rng, index: 1, times: 1 })
      pity = result.pity
      seq.push(result.draw.rarity)
    }

    // 前 9 抽只能是 3 星（自然出率被关掉、间隔未到）
    expect(seq.slice(0, 9)).toEqual([RARITY.R, RARITY.R, RARITY.R, RARITY.R, RARITY.R, RARITY.R, RARITY.R, RARITY.R, RARITY.R])
    // 第 10 抽被间隔保底抬升
    expect(seq[9]).toBeGreaterThanOrEqual(RARITY.SR)
    // 抬升后计数归零
    expect(pity.sinceLastSrAbove).toBe(0)
    // 第 10 抽被标记为 pity_type=4（间隔保底）
    expect(pity.totalDrawCount).toBe(10)
  })

  it('第 10 抽的 pityType 是间隔保底（4），且 isPityTriggered=true', () => {
    const rule = ruleWithNoNaturalSr()
    const rng = createRng(7)
    let pity = createPityState(POOL.pityGroup)
    let last = rollOne({ pool: POOL, pity, rule, rng, index: 1, times: 1 })

    for (let i = 2; i <= 10; i += 1) {
      pity = last.pity
      last = rollOne({ pool: POOL, pity, rule, rng, index: 1, times: 1 })
    }

    expect(last.draw.rarity).toBeGreaterThanOrEqual(RARITY.SR)
    expect(last.decision.intervalConstrained).toBe(true)
    expect(last.draw.pityType).toBe(PITY_TYPE.TEN_PULL)
    expect(last.draw.isPityTriggered).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// ② 中途出 4 星 → 计数归零，第 10 抽不再强制
// ---------------------------------------------------------------------------
describe('间隔保底 · 中途命中即重置', () => {
  it('十连第 3 抽出 4 星后，第 10 抽不再被强制抬升', () => {
    // 注意 rng 的消耗节奏：每抽固定 1 次"稀有度轮盘"，判定为 R 时再 1 次"从 3 星池取卡"，
    // 判定为 SR 时则是 1 次"UP 4 星判定" + 1 次"取卡"。所以下面 4 个 0.9 正好喂掉第 1、2 抽。
    // baseRate4=0.5：0.1 → SR，0.9 → R
    const rule: PityRule = { ...DEFAULT_PITY_RULE, baseRate5: 0, baseRate4: 0.5, baseRate3: 0.5 }
    const rng = scriptedRng([
      0.9, 0.9, // 第 1 抽：轮盘 R + 取 3 星卡
      0.9, 0.9, // 第 2 抽：同上
      0.1, 0.1, 0.9, // 第 3 抽：轮盘 SR + UP 判定命中 + 取 4 星 UP 卡
      0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, // 第 4~10 抽全 R
    ])

    const result = rollTen({ pool: POOL, pity: createPityState(POOL.pityGroup), rule, rng, times: 10 })

    expect(result.raritySeq[2]).toBe(RARITY.SR)
    // 计数被重置 → 第 10 抽的 sinceLastSrAbove+1 = 7 < 10，不触发
    expect(result.raritySeq[9]).toBe(RARITY.R)
    expect(result.items[9].pityType).toBe(PITY_TYPE.NONE)
    // 十连结束后「距上次 SR」应为 7
    expect(result.pity.sinceLastSrAbove).toBe(7)
  })
})

// ---------------------------------------------------------------------------
// ③ 前 9 抽全 3 星 → 第 10 抽抬升，且是"判定阶段抬升"不是事后改写
// ---------------------------------------------------------------------------
describe('间隔保底 · 抬升发生在判定阶段', () => {
  it('十连前 9 抽全 R 时，第 10 抽 rarity=4 且拿到的是 4 星池里的卡', () => {
    const rule = ruleWithNoNaturalSr()
    const rng = createRng(99)
    const result = rollTen({ pool: POOL, pity: createPityState(POOL.pityGroup), rule, rng, times: 10 })

    expect(result.raritySeq.slice(0, 9)).toEqual([
      RARITY.R,
      RARITY.R,
      RARITY.R,
      RARITY.R,
      RARITY.R,
      RARITY.R,
      RARITY.R,
      RARITY.R,
      RARITY.R,
    ])
    // raritySeq 第 10 位就是抬升后的值（序列不可变事实）
    expect(result.raritySeq[9]).toBe(RARITY.SR)
    expect(result.items[9].rarity).toBe(RARITY.SR)
    // 卡牌也必须来自 4 星池：若是"抽完再回改 rarity"，cardId 会仍是 3 星卡
    const srPool = new Set([...POOL.up4, ...POOL.pool4])
    expect(srPool.has(result.items[9].cardId)).toBe(true)
    // 前 9 抽的卡牌必须全部来自 3 星池（没有被连环改写）
    const rPool = new Set(POOL.pool3)
    expect(result.items.slice(0, 9).every((item) => rPool.has(item.cardId))).toBe(true)
    expect(result.items[9].pityType).toBe(PITY_TYPE.TEN_PULL)
  })
})

// ---------------------------------------------------------------------------
// ④ 可复现：同 seed 重放两次完全一致
// ---------------------------------------------------------------------------
describe('可复现性', () => {
  it('同一 seed 重放两次，raritySeq 与 cardId 序列完全一致', () => {
    const rule = DEFAULT_PITY_RULE
    const seed = 0xa1ca7

    const run = () => {
      const rng = createRng(seed)
      let pity = createPityState(POOL.pityGroup)
      const seq: Rarity[] = []
      const cards: string[] = []
      for (let i = 0; i < 5; i += 1) {
        const result = rollTen({ pool: POOL, pity, rule, rng, times: 10 })
        pity = result.pity
        seq.push(...result.raritySeq)
        cards.push(...result.items.map((item) => item.cardId))
      }
      return { seq, cards, pity }
    }

    const first = run()
    const second = run()

    expect(second.seq).toEqual(first.seq)
    expect(second.cards).toEqual(first.cards)
    expect(second.pity.sinceLastSsr).toBe(first.pity.sinceLastSsr)
    expect(second.pity.sinceLastSrAbove).toBe(first.pity.sinceLastSrAbove)
    expect(first.seq).toHaveLength(50)
  })
})
