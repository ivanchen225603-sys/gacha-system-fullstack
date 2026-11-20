/**
 * 强制场景参数（02 §5.1 硬约束 4）。
 *
 * 目的是让走查者"一次点击就命中边界"，而不是靠运气抽 90 次：
 *   ?force=ten-pity      前 9 抽全 3★，第 10 抽触发十连保底
 *   ?force=up-guarantee  歪过一次 → 下次 5★ 必 UP（并垫到硬保底临界，一抽即可验证）
 *   ?force=soft-pity     已垫 73 抽，下一抽进入软保底区间
 *   ?force=limit-closed  新手池已抽满 50 次 → CLOSED
 *   ?force=weak-net      首次返回 PENDING，1.5s 后 DONE
 *   ?force=warn-50       跨过 50 抽阈值，直接弹理性消费提示
 *   ?force=warn-100      跨过 100 抽阈值
 *   ?force=empty / error 三态走查（空态 / 错误态）
 */
import { RARITY } from '@aichar/shared/types'
import { createRng, rollTen } from '@aichar/shared/domain'
import type { PityRule, PityState, PoolConfig } from '@aichar/shared/domain'

export const SCENARIOS = [
  'none',
  'ten-pity',
  'up-guarantee',
  'soft-pity',
  'limit-closed',
  'weak-net',
  'warn-50',
  'warn-100',
  'empty',
  'error',
] as const

export type ForceScenario = (typeof SCENARIOS)[number]

let current: ForceScenario = 'none'

export function isScenario(value: string | null | undefined): value is ForceScenario {
  return typeof value === 'string' && (SCENARIOS as readonly string[]).includes(value)
}

/**
 * 当前场景是否就是 `name`（业务 handler 判断走查场景**只能**用这个）。
 *
 * ★ 别用 `isScenario('empty')` 当业务判断：`isScenario` 是**类型守卫**，
 *   入参一个字面量 `'empty'` 时它恒为 `true`（因为 `'empty'` 确实是合法场景名），
 *   handler 里这么写会让接口**永远返回空**，且类型检查完全发现不了。
 *   本项目曾因此在 10 处 handler 里把列表全部写空（U02 卡池列表首屏即为空态）。
 */
export function scenarioIs(name: ForceScenario): boolean {
  return current === name
}

export function setScenario(value: string | null | undefined): ForceScenario {
  current = isScenario(value) ? value : 'none'
  return current
}

export function getScenario(): ForceScenario {
  return current
}

/** 从 `location.search`（H5）或页面参数里解析 `?force=xxx` */
export function parseScenario(search: string): ForceScenario {
  const matched = /[?&]force=([a-z0-9-]+)/.exec(search)
  return setScenario(matched?.[1])
}

/**
 * 找一个"前 9 抽全 3★"的 seed（供 ten-pity 场景使用）。
 * 用 domain 的纯函数反查，**不修改 domain 的判定逻辑**——场景只是挑种子，不是改规则。
 */
export function findTenPitySeed(input: {
  pool: PoolConfig
  rule: PityRule
  pity: PityState
  maxAttempts?: number
}): number {
  const { pool, rule, pity, maxAttempts = 5000 } = input
  for (let seed = 1; seed <= maxAttempts; seed += 1) {
    const rng = createRng(seed)
    const snapshot: PityState = { ...pity, totalLimit: 0 }
    const result = rollTen({ pool, pity: snapshot, rule, rng, times: 10 })
    const firstNine = result.items.slice(0, 9)
    const allBelowSr = firstNine.every((item) => item.rarity < rule.srIntervalMinRarity)
    const lastOk = result.items[9] ? result.items[9].rarity >= rule.srIntervalMinRarity : false
    if (allBelowSr && lastOk) return seed
  }
  return 1
}
