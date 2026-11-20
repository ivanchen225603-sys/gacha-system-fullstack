/**
 * mock 的唯一内存状态（02 §5.1）。
 *
 * 设计约束：
 *  - **单一实例**：所有 handler 读写同一份 store，抽卡才能"真的"扣钱/推进保底/加图鉴；
 *  - **刷新即重置**：`resetStore()` 在每个应用启动时调用，避免走查时状态互相污染；
 *  - **无持久化**：M0 不接后端，也不需要 localStorage（主题等用户偏好走 platform/storage）。
 */
import type { PityState, PoolConfig } from '@aichar/shared/domain'
import { createPityState } from '@aichar/shared/domain'
import type { Rarity } from '@aichar/shared/types'
import type { DrawnCard, UserSettings } from '@aichar/shared/schema'

export interface UserCardRecord {
  cardId: string
  count: number
  firstObtainedAt: number
  lastObtainedAt: number
  isNew: boolean
  sourcePoolId: string
  convertedAmount: number
}

export interface DrawBatchRecord {
  batchId: string
  poolId: string
  times: 1 | 10
  payType: 1 | 2 | 3
  costAmount: number
  raritySummary: string
  seed: number
  algorithmVersion: string
  poolVersion: number
  pitySnapshot: PityState
  cards: DrawnCard[]
  createdAt: number
}

export interface DrawRecordRow {
  recordId: string
  batchId: string
  seq: number
  poolId: string
  poolName: string
  cardId: string
  cardName: string
  rarity: Rarity
  isUp: boolean
  isNew: boolean
  isPityTriggered: boolean
  pityType: number
  drawIndex: number
  createdAt: number
}

export interface LedgerRow {
  ledgerId: string
  currency: 1 | 2 | 3
  bizType: string
  changeAmount: number
  balanceAfter: number
  refId: string
  remark: string
  createdAt: number
}

export interface TaskProgressRow {
  taskId: string
  progress: number
  target: number
  completedAt: number | null
  claimedAt: number | null
}

export interface ShopOrderRow {
  orderNo: string
  itemId: string
  quantity: number
  priceDustTotal: number
  requestId: string
  createdAt: number
}

export interface IdemEntry {
  state: 'PENDING' | 'DONE' | 'FAILED'
  batchId: string | null
  payType: 1 | 2 | 3 | null
  preDeductAmount: number
  preDeducted: boolean
  estimatedDoneInMs: number
  failReason: string | null
  /** PENDING → DONE 的切换时刻（weak-net 场景用） */
  readyAt: number
  /** 幂等回放用：首次结果缓存 */
  payload: unknown
}

export interface MockStore {
  /** 自增序列（ID 确定性生成，不用 Math.random） */
  seq: number
  wallet: {
    diamond: number
    ticket: number
    dust: number
    freeToday: number
    freeDate: string
  }
  /** pityGroup → 保底状态 */
  pity: Record<string, PityState>
  /** poolId → 该池已抽次数（用于 total_limit 展示；同组共享 usedCount 也在 pity 里） */
  usedByPool: Record<string, number>
  inventory: Record<string, UserCardRecord>
  batches: DrawBatchRecord[]
  records: DrawRecordRow[]
  ledger: LedgerRow[]
  tasks: Record<string, TaskProgressRow>
  orders: ShopOrderRow[]
  /** 商店商品已兑换次数（stockType=2 用） */
  shopBought: Record<string, number>
  /** 背包：itemId → 数量 */
  bag: Record<string, number>
  settings: UserSettings
  profile: {
    userId: string
    nickname: string
    avatar: string
    uid: string
    phoneMasked: string
    badge: string
    realnameStatus: 'none' | 'pending' | 'verified'
    isMinor: boolean
    createdAt: number
  }
  realname: {
    maskedName: string
    maskedIdCard: string
    verifiedAt: number | null
  }
  session: {
    sessionDraws: number
    totalDraws: number
    warnLevel: number
    restUntil: number | null
  }
  today: {
    freeUsedByPool: Record<string, number>
    drawCountByPool: Record<string, number>
    cost: { diamond: number; ticket: number; dust: number }
  }
  seenAnnouncements: Record<string, boolean>
  idem: Record<string, IdemEntry>
  /** 抽卡用的固定种子基数（scenario=ten-pity 时被替换） */
  drawSeed: number
}

let store: MockStore | null = null

export function emptyStore(): MockStore {
  return {
    seq: 0,
    wallet: { diamond: 0, ticket: 0, dust: 0, freeToday: 0, freeDate: '' },
    pity: {},
    usedByPool: {},
    inventory: {},
    batches: [],
    records: [],
    ledger: [],
    tasks: {},
    orders: [],
    shopBought: {},
    bag: {},
    settings: {
      theme: 'goldcloth',
      reduceMotion: false,
      vibration: true,
      skipDefault: false,
      sound: true,
    },
    profile: {
      userId: 'u-1001',
      nickname: '圣域来客',
      avatar: '',
      uid: '1001 8823',
      phoneMasked: '',
      badge: '内测先行者',
      realnameStatus: 'none',
      isMinor: false,
      createdAt: 0,
    },
    realname: { maskedName: '', maskedIdCard: '', verifiedAt: null },
    session: { sessionDraws: 0, totalDraws: 0, warnLevel: 0, restUntil: null },
    today: { freeUsedByPool: {}, drawCountByPool: {}, cost: { diamond: 0, ticket: 0, dust: 0 } },
    seenAnnouncements: {},
    idem: {},
    drawSeed: 20261113,
  }
}

export function getStore(): MockStore {
  if (!store) store = emptyStore()
  return store
}

/** 测试与"重进应用"用：清空所有状态 */
export function resetStore(): MockStore {
  store = emptyStore()
  return store
}

/** 用持久化快照整体替换当前 store（bootstrap 恢复用） */
export function replaceStore(next: MockStore): MockStore {
  store = next
  return store
}

/** 确定性 ID：`b-000001` */
export function nextId(prefix: string): string {
  const current = getStore()
  current.seq += 1
  return `${prefix}-${String(current.seq).padStart(6, '0')}`
}

export function ensurePity(pools: PoolConfig[], pityGroup: string): PityState {
  const existing = getStore().pity[pityGroup]
  if (existing) return existing
  const pool = pools.find((item) => item.pityGroup === pityGroup)
  const created = createPityState(pityGroup, pool?.totalLimit ?? 0)
  getStore().pity[pityGroup] = created
  return created
}

export function setPity(pityGroup: string, state: PityState): void {
  getStore().pity[pityGroup] = state
}

/** 追加一条货币流水（流水只增不删，01 §3.1） */
export function pushLedger(
  row: Omit<LedgerRow, 'ledgerId' | 'createdAt'> & { createdAt?: number },
): LedgerRow {
  const store = getStore()
  const entry: LedgerRow = {
    ledgerId: nextId('lg'),
    currency: row.currency,
    bizType: row.bizType,
    changeAmount: row.changeAmount,
    balanceAfter: row.balanceAfter,
    refId: row.refId,
    remark: row.remark,
    createdAt: row.createdAt ?? Date.now(),
  }
  store.ledger.unshift(entry)
  return entry
}

/** 是否首次获得该卡（决定 `isNew` 角标与"新卡不可转化"） */
export function isNewCard(cardId: string): boolean {
  return !getStore().inventory[cardId]
}

/** 累加持有数量（重复卡 count+1，不覆盖 firstObtainedAt） */
export function addCard(
  cardId: string,
  poolId: string,
  at: number,
): { count: number; isNew: boolean } {
  const store = getStore()
  const existing = store.inventory[cardId]
  if (existing) {
    existing.count += 1
    existing.lastObtainedAt = at
    return { count: existing.count, isNew: false }
  }
  store.inventory[cardId] = {
    cardId,
    count: 1,
    firstObtainedAt: at,
    lastObtainedAt: at,
    isNew: true,
    sourcePoolId: poolId,
    convertedAmount: 0,
  }
  return { count: 1, isNew: true }
}
