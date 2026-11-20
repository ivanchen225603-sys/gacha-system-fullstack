/**
 * 种子数据（首次启动装载）。
 *
 * 数据来源分两类，界线要清楚：
 *  - **业务配置**（卡池 / 卡牌 / 规则 / 商品 / 任务 / 公告 / FAQ / 主题）直接来自
 *    `@aichar/game-config`，与前端 mock 同源，保证"前端能抽的池后端也认"；
 *  - **用户态数据**（钱包 / 保底 / 图鉴 / 券 / 道具）由本文件造，属于演示账号的初始资产。
 *
 * 生产环境不会跑这个文件（`SEED=0`），它只服务于本地联调与自动化测试。
 */
import { createPityState } from '@aichar/shared/domain'
import { POOLS, TASKS } from '@aichar/game-config'
import { nowTs, todayKey } from '../common/envelope.js'
import { keyOf, type MemoryStore } from './store.js'

/** 演示用户：前后端联调统一用这个账号 */
export const DEMO_USER_ID = 'u_10001'
export const DEMO_UID = '10001'
export const DEMO_PHONE = '13800008888'

/**
 * 演示账号初始钱包 —— **单独导出，不要写回字面量**。
 *
 * 为什么提成常量：`test/api.spec.ts` 里 U16/U30 断言的是"接口返回的钱包 == 播种的钱包"，
 * 如果两处各写死 `1200`，任何一次调整演示资产都会造成测试假红，而假红会被当成
 * "接口坏了"排查半天。断言应引用本常量，改数值只改这里。
 *
 * 数值口径（★ 不要为了"省券"把 ticket 降回个位数）：
 *  - 十连需要 `10 × costSingle`，`pool_perm.costSingle = 160`，即 1600 钻或 10 券；
 *  - 支付优先级是 `免费 > 券 > 钻`（见 `packages/shared/src/domain/payPriority.ts`）；
 *  - 所以 ticket < 10 时，演示账号**点不动十连** → 前端联调/QA 走查会直接撞 30004，
 *    并且任务 t4「完成一次十连」在演示环境永远完不成（t5 同理，凑不满 10 种卡）。
 *  - diamond 保持 1200：它同时是"钻石够单抽、不够十连"这条边界的产品演示值。
 */
export const DEMO_WALLET = {
  diamond: 1200,
  /** 给 12 张：够一次十连（留 2 张余量看"券不足"以外的路径），且不再依赖钻石 */
  ticket: 12,
  dust: 800,
  freeToday: 1,
} as const

export function seedStore(store: MemoryStore): void {
  const at = nowTs()

  store.users.set(DEMO_USER_ID, {
    userId: DEMO_USER_ID,
    uid: DEMO_UID,
    phone: DEMO_PHONE,
    nickname: '圣域新兵',
    avatar: '',
    badge: '青铜圣斗士',
    realnameStatus: 'none',
    realnameMasked: null,
    realnameHash: null,
    isMinor: false,
    banned: false,
    createdAt: at,
  })

  store.wallets.set(DEMO_USER_ID, {
    userId: DEMO_USER_ID,
    diamond: DEMO_WALLET.diamond,
    ticket: DEMO_WALLET.ticket,
    dust: DEMO_WALLET.dust,
    freeToday: DEMO_WALLET.freeToday,
    freeDate: todayKey(at),
  })

  store.settings.set(DEMO_USER_ID, {
    userId: DEMO_USER_ID,
    theme: 'goldcloth',
    reduceMotion: false,
    vibration: true,
    skipDefault: false,
    sound: true,
  })

  // 每个 pity_group 一条保底状态（共享组只留一条，避免多池各算一套）
  for (const pool of POOLS) {
    const key = keyOf(DEMO_USER_ID, pool.pityGroup)
    if (store.pity.has(key)) continue
    store.pity.set(key, {
      userId: DEMO_USER_ID,
      ...createPityState(pool.pityGroup, pool.totalLimit ?? 0),
    })
  }

  // 任务进度：daily 按当天日期建周期键，growth 为固定周期
  for (const task of TASKS) {
    if (!task.enabled) continue
    const periodKey = task.group === 'daily' ? todayKey(at) : 'growth'
    store.tasks.set(keyOf(DEMO_USER_ID, task.id, periodKey), {
      userId: DEMO_USER_ID,
      taskId: task.id,
      periodKey,
      progress: 0,
      completedAt: null,
      claimedAt: null,
    })
  }

  // 图鉴：给 4 张不同稀有度的卡，其中一张 count>1（U14 转化要"至少留一张"才有得转），
  // 一张 isNew=true（U15 清除新卡标记、U12 的新卡角标都要有数据可看）。
  // 注意这里**不造假抽卡记录**：records 只由真实抽卡产生，否则 B11 重放校验会永久不一致。
  const ownedSeeds: Array<[string, number, boolean]> = [
    ['c5_01', 3, true],
    ['c4_01', 2, false],
    ['c3_01', 2, false],
    ['c2_01', 1, false],
  ]
  for (const [cardId, count, isNew] of ownedSeeds) {
    store.owned.set(keyOf(DEMO_USER_ID, cardId), {
      userId: DEMO_USER_ID,
      cardId,
      count,
      isNew,
      firstObtainedAt: at - 3 * 86_400_000,
      lastObtainedAt: at - 86_400_000,
    })
  }

  // 券包：三种状态各一条，便于页面走查（有效/已用/已过期）
  store.coupons.push(
    {
      couponId: 'cp-0001',
      userId: DEMO_USER_ID,
      name: '限定池十连券',
      type: 1,
      amount: 1,
      expireAt: at + 7 * 86_400_000,
      status: 'valid',
      source: '活动赠送',
    },
    {
      couponId: 'cp-0002',
      userId: DEMO_USER_ID,
      name: '新手抽卡券',
      type: 1,
      amount: 1,
      expireAt: at + 30 * 86_400_000,
      status: 'valid',
      source: '任务奖励',
    },
    {
      couponId: 'cp-0003',
      userId: DEMO_USER_ID,
      name: '新手见面礼',
      type: 1,
      amount: 1,
      expireAt: at - 86_400_000,
      status: 'expired',
      source: '新手活动',
    },
  )

  // 背包：徽章 / 头像框 / 自选卡
  store.items.push(
    {
      itemId: 'it-0001',
      userId: DEMO_USER_ID,
      // 2 = 徽章（原值 1 是"抽卡券"，与 name 语义错位，U19 会显示"青铜徽章 / 抽卡券"）
      itemType: 2,
      itemRefId: 'badge_bronze',
      name: '青铜徽章',
      count: 1,
      expireAt: null,
      iconUrl: '',
    },
    {
      itemId: 'it-0002',
      userId: DEMO_USER_ID,
      // 4 = 头像框
      itemType: 4,
      itemRefId: 'frame_gold',
      name: '黄金头像框',
      count: 1,
      expireAt: null,
      iconUrl: '',
    },
    {
      itemId: 'it-0003',
      userId: DEMO_USER_ID,
      itemType: 3,
      itemRefId: 'pick_ssr',
      name: 'SSR 自选券',
      count: 2,
      expireAt: at + 15 * 86_400_000,
      iconUrl: '',
    },
  )

  // 卡池当前生效版本：发布/灰度用（01 §2.7）
  for (const pool of POOLS) {
    store.poolVersions.set(pool.id, 1)
  }
}
