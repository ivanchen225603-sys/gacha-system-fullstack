/**
 * 内存仓储（默认实现）。
 *
 * 设计取舍：架构文档的生产链路是 MySQL 分库分表 + Redis 集群 + Kafka，
 * 但那套东西没有中间件就跑不起来、也就无法测试。这里把**同一套业务语义**
 * 实现在内存里：
 *   - 分表键 `userId` → `Map` 的 key 前缀，语义等价于"同用户落同一分片"；
 *   - 幂等键 → `idem` 表 + TTL 判定，等价于 `SET NX PX`；
 *   - 用户内串行 → `UserLock`（见 user-lock.ts），等价于 Redis 单 slot 单线程。
 *
 * 换成 MySQL 只需实现同名仓储接口（`REPO=mysql`），业务代码零改动。
 */
import type { PityState } from '@aichar/shared/domain'
import type { DrawnCard } from '@aichar/shared/schema'

export interface UserEntity {
  userId: string
  uid: string
  phone: string
  nickname: string
  avatar: string
  badge: string
  realnameStatus: 'none' | 'pending' | 'verified'
  /** 只存掩码与哈希，明文身份证号不入库（01 §5.2.6） */
  realnameMasked: string | null
  realnameHash: string | null
  isMinor: boolean
  banned: boolean
  createdAt: number
}

export interface WalletEntity {
  userId: string
  diamond: number
  ticket: number
  dust: number
  /** 今日免费抽剩余次数（每日重置） */
  freeToday: number
  freeDate: string
}

export interface PityEntity extends PityState {
  userId: string
}

export interface BatchEntity {
  batchId: string
  userId: string
  poolId: string
  requestId: string
  times: 1 | 10
  payType: 1 | 2 | 3
  costAmount: number
  seed: number
  algorithmVersion: string
  ruleVersion?: string
  configSnapshot?: import('../modules/admin/admin.state.js').PublishedPool
  poolVersion: number
  raritySeq: number[]
  /** 完整 DTO（含 style/color/tagline/rarityEffect）——U07 直接回放，免二次装配 */
  cards: DrawnCard[]
  createdAt: number
}

export interface DrawnCardEntity {
  seq: number
  cardId: string
  name: string
  title: string
  rarity: number
  isUp: boolean
  isNew: boolean
  isPityTriggered: boolean
  pityType: number
}

export interface RecordEntity {
  recordId: string
  userId: string
  batchId: string
  seq: number
  poolId: string
  poolName: string
  cardId: string
  cardName: string
  rarity: number
  isUp: boolean
  isNew: boolean
  isPityTriggered: boolean
  pityType: number
  drawIndex: number
  seed: number
  pitySnapshot: PityState
  algorithmVersion: string
  ruleVersion?: string
  configSnapshot?: import('../modules/admin/admin.state.js').PublishedPool
  poolVersion: number
  createdAt: number
}

export interface OwnedCardEntity {
  userId: string
  cardId: string
  count: number
  isNew: boolean
  firstObtainedAt: number
  lastObtainedAt: number
}

export interface LedgerEntity {
  ledgerId: string
  userId: string
  /** 1 钻石 / 2 抽卡券 / 3 星尘 */
  currency: 1 | 2 | 3
  bizType: string
  changeAmount: number
  balanceAfter: number
  refId: string | null
  remark: string
  createdAt: number
}

export interface CouponEntity {
  couponId: string
  userId: string
  name: string
  type: number
  amount: number
  expireAt: number
  status: 'valid' | 'used' | 'expired'
  source: string
}

export interface ItemEntity {
  itemId: string
  userId: string
  itemType: number
  itemRefId: string
  name: string
  count: number
  expireAt: number | null
  iconUrl: string
}

export interface TaskProgressEntity {
  userId: string
  taskId: string
  /** 周期键：daily=YYYY-MM-DD / growth=fixed（01 §3.4.2） */
  periodKey: string
  progress: number
  completedAt: number | null
  claimedAt: number | null
}

export interface ShopOrderEntity {
  orderNo: string
  userId: string
  itemId: string
  quantity: number
  priceDustTotal: number
  requestId: string
  createdAt: number
}

export interface ConvertLogEntity {
  userId: string
  cardId: string
  count: number
  diamondGain: number
  dustGain: number
  requestId: string
  createdAt: number
}

export interface IdemEntity {
  key: string
  userId: string
  state: 'PENDING' | 'DONE' | 'FAILED'
  payload: unknown
  failReason: string | null
  preDeductAmount: number
  preDeducted: boolean
  payType: 1 | 2 | 3 | null
  createdAt: number
  readyAt: number
}

export interface SessionEntity {
  tokenId: string
  userId: string
  expiresAt: number
  revoked: boolean
}

export interface SettingsEntity {
  userId: string
  theme: string
  reduceMotion: boolean
  vibration: boolean
  skipDefault: boolean
  sound: boolean
}

export interface DailyCounterEntity {
  userId: string
  date: string
  draws: number
}

export interface SessionCounterEntity {
  userId: string
  sessionKey: string
  draws: number
  restUntil: number | null
}

export class MemoryStore {
  users = new Map<string, UserEntity>()
  wallets = new Map<string, WalletEntity>()
  pity = new Map<string, PityEntity>()
  settings = new Map<string, SettingsEntity>()
  owned = new Map<string, OwnedCardEntity>()
  tasks = new Map<string, TaskProgressEntity>()
  sessions = new Map<string, SessionEntity>()
  idem = new Map<string, IdemEntity>()
  batches: BatchEntity[] = []
  records: RecordEntity[] = []
  ledger: LedgerEntity[] = []
  coupons: CouponEntity[] = []
  items: ItemEntity[] = []
  orders: ShopOrderEntity[] = []
  converts: ConvertLogEntity[] = []
  daily = new Map<string, DailyCounterEntity>()
  counter = new Map<string, SessionCounterEntity>()
  /** 用户 × 卡池已用次数（total_limit） */
  poolUsed = new Map<string, number>()
  /** 公告已读标记 */
  announcementRead = new Map<string, Set<string>>()
  /** 后台配置版本（发布/灰度用） */
  poolVersions = new Map<string, number>()

  private seq = 0

  nextId(prefix: string): string {
    this.seq += 1
    return `${prefix}-${String(this.seq).padStart(8, '0')}`
  }

  reset(): void {
    this.users.clear()
    this.wallets.clear()
    this.pity.clear()
    this.settings.clear()
    this.owned.clear()
    this.tasks.clear()
    this.sessions.clear()
    this.idem.clear()
    this.batches.length = 0
    this.records.length = 0
    this.ledger.length = 0
    this.coupons.length = 0
    this.items.length = 0
    this.orders.length = 0
    this.converts.length = 0
    this.daily.clear()
    this.counter.clear()
    this.poolUsed.clear()
    this.announcementRead.clear()
    this.poolVersions.clear()
    this.seq = 0
  }
}

/** 组合键工具：`${userId}:${x}` —— 等价于按 user_id 分片的路由键 */
export const keyOf = (...parts: Array<string | number>): string => parts.join(':')
