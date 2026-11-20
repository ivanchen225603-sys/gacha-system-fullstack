/**
 * 服务端生效的保底规则与卡池配置（由 `@aichar/game-config` 派生）。
 *
 * 为什么单独一层而不是各处直接读 fixtures：
 *   - `PityRule` 是 `shared/domain` 的领域类型，fixtures 是数据库表形态，两者字段名不同；
 *     转换只应发生一次，否则"某个 handler 少传一个 srInterval"这类 bug 无法收敛；
 *   - 后台发布新版本时，这一层就是"从库里读当前生效规则"的替换点。
 *
 * ★ 与 `api-mock/src/view.ts` 的 `RULE` 保持同一口径 —— 前后端算出的保底进度必须一致，
 *   否则"前端显示还差 1 抽、后端说已保底"这种漂移会直接变成客诉。
 */
import { DEFAULT_PITY_RULE } from '@aichar/shared/domain'
import type { PityRule, PoolConfig } from '@aichar/shared/domain'
import { POOLS, RULES } from '@aichar/game-config'

/** 首版保底规则（fixtures/rules.json → 领域类型） */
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

/** 卡池 → 抽卡引擎入参（只保留引擎需要的字段，避免把排期/文案带进纯函数） */
export const POOL_CONFIGS: PoolConfig[] = POOLS.map((pool) => ({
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
  // N 档卡池：旧配置可能没有这个字段，缺省时引擎会回退到 pool3
  pool2: pool.pool2 ?? [],
}))

/** 抽卡算法版本号（落库到 `draw_batch.algorithm_version`，审计重放要用） */
export const ALGORITHM_VERSION = RULES.algorithmVersion

/** 卡池配置版本（发布后自增，灰度期两版本并存） */
export const DEFAULT_POOL_VERSION = 1

export function poolConfigOf(poolId: string): PoolConfig | undefined {
  return POOL_CONFIGS.find((config) => config.id === poolId || config.code === poolId)
}
