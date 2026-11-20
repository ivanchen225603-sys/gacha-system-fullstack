/**
 * 领域共享类型：保底状态、规则、卡池配置。
 * 这些结构同时被 `shared/domain` 的纯函数、`api-mock` 的 store、（将来的）服务端使用。
 */
import type { CardStyle, PityType, Rarity } from '../types/enums.js'

/** 保底状态（= 01 §3.3 `user_pity_state` 的内存形态） */
export interface PityState {
  pityGroup: string
  /** 该组累计抽数 */
  totalDrawCount: number
  /** 该用户在该卡池的累计已抽次数（对齐 total_limit；新手池 50） */
  usedCount: number
  /** 距上次 SSR 的抽数（硬保底计数，核心） */
  sinceLastSsr: number
  /**
   * 距上次 **≥SR（4 星及以上）** 的抽数（间隔保底计数，跨单抽/十连持久化）。
   *
   * ★ 这是"每 10 抽必出 SR"的唯一依据（公示口径 `rules.rarityRates[1].pityNote`）。
   *   原型 `store.js` 的 `pity.since4` 就是这个字段；移植时曾丢掉它，
   *   导致单抽玩家 100 抽可能 0 张 4 星 —— 属虚假公示，已修复。
   */
  sinceLastSrAbove: number
  /** 软保底爬升计数（进入软保底区间后每抽 +1） */
  softPityCounter: number
  /** UP 歪的次数（大保底计数；**只对 5 星生效**） */
  upMissCount: number
  lastSsrCardId: string | null
  closed: boolean
  /** 卡池总次数上限，0 = 不限 */
  totalLimit: number
}

/** 保底规则（= 01 §3.2 `guarantee_rule` 的子集，首版口径） */
export interface PityRule {
  ruleVersion: string
  hardRarity: Rarity
  hardAt: number
  softRarity: Rarity
  softStartAt: number
  /** 每抽爬升的绝对概率（0.06 = +6 个百分点） */
  stepPerDraw: number
  baseRate5: number
  baseRate4: number
  /** R（3 星）基础概率，默认 0.243；剩余为 N */
  baseRate3: number
  /**
   * 间隔保底：每 `srInterval` 抽必出 ≥ `srIntervalMinRarity`（默认每 10 抽必出 SR）。
   *
   * 与 `hardAt` 的区别：`hardAt` 是 5 星硬保底，`srInterval` 是 4 星及以上的间隔保底，
   * 两者**同时生效**，一个判 5 星、一个判 ≥4 星，互不覆盖。
   * 约束在"稀有度判定阶段"生效（`max(抽样值, minRarity)`），不是抽完回改。
   */
  srInterval: number
  /** 间隔保底的最低稀有度（首版 = SR） */
  srIntervalMinRarity: Rarity
  /** UP 占比（0.5） */
  upRate: number
  /** 歪几次后必 UP */
  upMissThreshold: number
}

/** 卡池抽卡配置（= `card_pool` + `pool_card_weight` 的内存形态） */
export interface PoolConfig {
  id: string
  code: string
  name: string
  pityGroup: string
  totalLimit: number
  dailyLimit: number
  hasFree: boolean
  hasUp: boolean
  costSingle: number
  costTen: number
  ruleVersion: string
  up5: string[]
  up4: string[]
  off5: string[]
  pool5: string[]
  pool4: string[]
  pool3: string[]
  /** N（2 星）卡池，可为空（旧配置缺省时抽卡回退到 pool3） */
  pool2: string[]
}

/** 卡牌静态配置 */
export interface CardConfig {
  id: string
  name: string
  title: string
  rarity: Rarity
  series: string
  attr: string
  color: string
  style: CardStyle
  tagline: string
  description: string
  imageUrl: string
  thumbUrl: string
  rarityEffect: number
}

/** 单抽的判定产物（不含状态推进，便于审计比对 raritySeq） */
export interface RolledDraw {
  cardId: string
  rarity: Rarity
  isUp: boolean
  isPityTriggered: boolean
  pityType: PityType
  /** 本抽判定时用的 5 星概率（审计/公示对账用） */
  chance5AtDraw: number
}
