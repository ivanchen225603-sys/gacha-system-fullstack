/**
 * 资产操作（钱包 / 流水 / 任务进度）的**唯一写入口**。
 *
 * 为什么收敛到一个 service：本项目有三条"钱"的链路（抽卡扣费、重复卡转化、
 * 任务与商店发放），任何一条绕过流水直接改 `wallet.diamond` 都会导致
 * "余额对得上、流水对不上"，事后无法对账。所以硬规则是：
 *   **想改钱包，必须走 `grant` / `deduct`，它们内部自动写一条 ledger。**
 *
 * 免费次数重置也在这里：`freeToday` 的日期一过期就回满，业务代码不需要
 * 关心"今天是不是新的一天"。
 */
import { Inject, Injectable } from '@nestjs/common'
import { ERROR_CODE } from '@aichar/shared/schema'
import { CURRENCY_LABEL, type CurrencyType } from '@aichar/shared/types'
import { TASKS, type TaskFixture } from '@aichar/game-config'
import { nowTs, todayKey } from '../common/envelope.js'
import { AppError } from '../common/errors.js'
import { keyOf, type LedgerEntity, type TaskProgressEntity, type WalletEntity } from './store.js'
import { StoreService } from './store.service.js'

export interface LedgerInput {
  currency: CurrencyType
  bizType: string
  changeAmount: number
  refId: string | null
  remark: string
  at?: number
}

/**
 * 收集类任务（t5）的 id 与达成门槛。
 *
 * 门槛 10 是**产品语义**（"收集 10 件圣衣"），不在 fixture 里 ——
 * `TASKS` 里 t5 的 `targetValue` 是 1，表达的是"达成即完成"（二值任务），
 * 不是"要收 10 次"。所以这两个常量必须放在服务端，且只有一处。
 */
const COLLECTION_TASK_ID = 't5'
const COLLECTION_TASK_THRESHOLD = 10

@Injectable()
export class AssetService {
  constructor(@Inject(StoreService) private readonly storeService: StoreService) {}

  private get store() {
    return this.storeService.store
  }

  /** 取钱包；跨天时重置免费次数 */
  walletOf(userId: string): WalletEntity {
    const today = todayKey()
    const existing = this.store.wallets.get(userId)
    if (!existing) {
      const created: WalletEntity = {
        userId,
        diamond: 0,
        ticket: 0,
        dust: 0,
        freeToday: 1,
        freeDate: today,
      }
      this.store.wallets.set(userId, created)
      return created
    }
    if (existing.freeDate !== today) {
      existing.freeDate = today
      existing.freeToday = 1
    }
    return existing
  }

  /** 写一条流水（余额由调用方保证已更新后用 `balanceAfter` 记录） */
  pushLedger(userId: string, input: LedgerInput): LedgerEntity {
    const wallet = this.walletOf(userId)
    const balanceAfter =
      input.currency === 1 ? wallet.diamond : input.currency === 2 ? wallet.ticket : wallet.dust
    const row: LedgerEntity = {
      ledgerId: this.store.nextId('lg'),
      userId,
      currency: input.currency,
      bizType: input.bizType,
      changeAmount: input.changeAmount,
      balanceAfter,
      refId: input.refId,
      remark: input.remark || `${CURRENCY_LABEL[input.currency]}变动`,
      createdAt: input.at ?? nowTs(),
    }
    this.store.ledger.unshift(row)
    return row
  }

  /** 发放（正数入账 + 流水） */
  grant(userId: string, currency: CurrencyType, amount: number, bizType: string, refId: string | null, remark: string): WalletEntity {
    const wallet = this.walletOf(userId)
    if (currency === 1) wallet.diamond += amount
    else if (currency === 2) wallet.ticket += amount
    else wallet.dust += amount
    this.pushLedger(userId, { currency, bizType, changeAmount: amount, refId, remark })
    return wallet
  }

  /**
   * 扣减（不足即抛业务错误 + 对应错误码）。
   * 注意调用方必须先把"够不够"判完再调 —— 这里的错误码只是兜底。
   */
  deduct(
    userId: string,
    currency: CurrencyType,
    amount: number,
    bizType: string,
    refId: string | null,
    remark: string,
  ): WalletEntity {
    const wallet = this.walletOf(userId)
    const balance = currency === 1 ? wallet.diamond : currency === 2 ? wallet.ticket : wallet.dust
    if (balance < amount) {
      const code =
        currency === 1
          ? ERROR_CODE.DIAMOND_NOT_ENOUGH
          : currency === 2
            ? ERROR_CODE.TICKET_NOT_ENOUGH
            : ERROR_CODE.DUST_NOT_ENOUGH
      throw new AppError(code)
    }
    if (currency === 1) wallet.diamond -= amount
    else if (currency === 2) wallet.ticket -= amount
    else wallet.dust -= amount
    this.pushLedger(userId, { currency, bizType, changeAmount: -amount, refId, remark })
    return wallet
  }

  // ---------------------------------------------------------------------------
  // 任务进度
  // ---------------------------------------------------------------------------

  /** 周期键：每日任务按日期重置，成长任务固定为 `growth`（01 §3.4.2） */
  periodKeyOf(task: TaskFixture): string {
    return task.group === 'daily' ? todayKey() : 'growth'
  }

  /** 取（必要时创建）任务进度行 */
  taskOf(userId: string, task: TaskFixture): TaskProgressEntity {
    const periodKey = this.periodKeyOf(task)
    const key = keyOf(userId, task.id, periodKey)
    const existing = this.store.tasks.get(key)
    if (existing) return existing
    const created: TaskProgressEntity = {
      userId,
      taskId: task.id,
      periodKey,
      progress: 0,
      completedAt: null,
      claimedAt: null,
    }
    this.store.tasks.set(key, created)
    return created
  }

  /**
   * 推进任务进度（`delta` 默认 1）。
   * 达成即写 `completedAt`，领取留给 U21 —— 两者分开，避免"自动发放"导致重复入账。
   */
  bumpTask(userId: string, taskId: string, delta = 1): void {
    const task = TASKS.find((item) => item.id === taskId)
    if (!task || !task.enabled) return
    const row = this.taskOf(userId, task)
    row.progress = Math.min(task.targetValue, row.progress + delta)
    if (row.progress >= task.targetValue && row.completedAt === null) {
      row.completedAt = nowTs()
    }
  }

  /** 该用户所有任务进度（U20 列表用，一次取齐避免 N 次查表） */
  allTasksOf(userId: string): TaskProgressEntity[] {
    return TASKS.filter((task) => task.enabled).map((task) => this.taskOf(userId, task))
  }

  /** 该用户已拥有卡牌的**种数**（按卡去重，与抽到的张数无关） */
  ownedCountOf(userId: string): number {
    let count = 0
    for (const owned of this.store.owned.values()) {
      if (owned.userId === userId) count++
    }
    return count
  }

  /**
   * 同步「收集类」任务（t5 收集 10 件圣衣）。
   *
   * 为什么要有这个集中入口：t5 的事实是"该用户拥有多少**种**卡"，而这个事实会被
   * 抽卡、种子、兑换等多个入口改变。如果只在 U12 图鉴读口判定，就会出现
   * **用户已经拥有 12 种卡、但没进过图鉴页 → 任务进度还是 0** 的错位：进度落后于事实，
   * 红点也不亮。所以判定收在这里，凡是会改变图鉴的写路径都调一次。
   *
   * 幂等性来自 `bumpTask`（`progress = min(targetValue, progress + delta)`、`completedAt`
   * 只写一次），重复调用不会多计、也不会重复发奖（发奖只在 U21 claim 路径）。
   *
   * 生产形态：这里换成 `SELECT COUNT(*) FROM user_card WHERE user_id = ?`
   * （`user_card` 主键 `(user_id, card_id)` 天然覆盖），不要沿用内存遍历。
   */
  syncCollectionTask(userId: string): void {
    const task = TASKS.find((item) => item.id === COLLECTION_TASK_ID)
    if (!task || !task.enabled) return
    if (this.ownedCountOf(userId) < COLLECTION_TASK_THRESHOLD) return
    this.bumpTask(userId, COLLECTION_TASK_ID)
  }
}
