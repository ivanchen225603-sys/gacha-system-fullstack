/**
 * seed：把 fixtures 装载成一份初始内存状态（02 §5.1 / §1.6）。
 * 初始值对齐原型与 01 §3.3：钻石 12800 / 抽卡券 12 / 星尘 35 / 今日免费 1。
 */
import { todayKey } from '@aichar/shared/format'
import { getStore, resetStore, type MockStore } from './store.js'
import { POOLS, TASKS, ANNOUNCEMENTS } from './fixtures/index.js'
import { RULE, pityOf, POOL_CONFIGS } from './view.js'
import { findTenPitySeed, getScenario } from './scenario.js'

export const INITIAL_WALLET = {
  diamond: 12800,
  ticket: 12,
  dust: 35,
  freeToday: 1,
} as const

/** 新手池固定 id（fixtures 里的 pool_beginner） */
export const BEGINNER_POOL_ID = 'pool_beginner'
/** 当前主推限定池 id */
export const FEATURED_POOL_ID = 'pool_star'

export function seedStore(at = Date.now()): MockStore {
  const store = resetStore()
  store.wallet = {
    diamond: INITIAL_WALLET.diamond,
    ticket: INITIAL_WALLET.ticket,
    dust: INITIAL_WALLET.dust,
    freeToday: INITIAL_WALLET.freeToday,
    freeDate: todayKey(at),
  }
  store.profile.createdAt = at
  store.profile.phoneMasked = '138****8216'

  // 三个保底分组（limited_s1 / permanent / beginner）
  for (const group of new Set(POOLS.map((pool) => pool.pityGroup))) {
    const pool = POOLS.find((item) => item.pityGroup === group)
    if (!pool) continue
    pityOf(pool)
    store.usedByPool[pool.id] = 0
  }

  // 任务：每日任务 progress=0，成长任务 progress=0（领取后才推进）
  for (const task of TASKS) {
    store.tasks[task.id] = {
      taskId: task.id,
      progress: 0,
      target: task.targetValue,
      completedAt: null,
      claimedAt: null,
    }
  }

  // 公告：全部未读
  for (const item of ANNOUNCEMENTS) store.seenAnnouncements[item.id] = false

  // 首屏给两张已拥有的卡，图鉴页不至于空着（也便于验证"重复 → 转化"链路）
  // 多给几张重复卡，方便走「转化」页（保留 1 张，其余可转化）
  const ownedAt = at - 86_400_000
  const seedOwned = (cardId: string, count: number, isNew: boolean): void => {
    store.inventory[cardId] = {
      cardId,
      count,
      firstObtainedAt: ownedAt,
      lastObtainedAt: ownedAt,
      isNew,
      sourcePoolId: FEATURED_POOL_ID,
      convertedAmount: 0,
    }
  }
  seedOwned('c5_01', 3, false)
  seedOwned('c4_01', 4, true)
  seedOwned('c2_01', 6, false)

  applyScenario(getScenario())
  return store
}

/**
 * 应用强制场景（只改**初始状态**或**种子**，绝不改判定逻辑）。
 * 见 `scenario.ts` 的场景清单。
 */
export function applyScenario(scenario: string): void {
  const store = getStore()
  const featured = POOLS.find((pool) => pool.id === FEATURED_POOL_ID)
  const beginner = POOLS.find((pool) => pool.id === BEGINNER_POOL_ID)

  switch (scenario) {
    case 'ten-pity': {
      // 找一个"前 9 抽全 3★"的种子 → 第 10 抽必然触发十连保底
      if (featured) {
        const pity = pityOf(featured)
        store.drawSeed = findTenPitySeed({
          pool: POOL_CONFIGS.find((p) => p.id === featured.id) ?? POOL_CONFIGS[0],
          rule: RULE,
          pity,
        })
      }
      break
    }
    case 'up-guarantee': {
      // 已经歪过一次 + 垫到硬保底临界：一抽即可验证"下次 5★ 必为 UP"
      if (featured) {
        const pity = pityOf(featured)
        const next = { ...pity, upMissCount: RULE.upMissThreshold, sinceLastSsr: RULE.hardAt - 1 }
        store.pity[pity.pityGroup] = next
      }
      break
    }
    case 'soft-pity': {
      if (featured) {
        const pity = pityOf(featured)
        store.pity[pity.pityGroup] = { ...pity, sinceLastSsr: RULE.softStartAt - 1 }
      }
      break
    }
    case 'limit-closed': {
      if (beginner) {
        const pity = pityOf(beginner)
        store.pity[pity.pityGroup] = {
          ...pity,
          totalLimit: beginner.totalLimit,
          usedCount: beginner.totalLimit,
          closed: true,
        }
        store.usedByPool[beginner.id] = beginner.totalLimit
      }
      break
    }
    case 'warn-50': {
      store.session.sessionDraws = 49
      store.session.warnLevel = 0
      break
    }
    case 'warn-100': {
      store.session.sessionDraws = 99
      store.session.warnLevel = 1
      break
    }
    default:
      break
  }
}
