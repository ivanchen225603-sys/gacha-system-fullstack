/**
 * 抽卡执行引擎（U06 / U07 / U08 的领域核心）。
 *
 * ## 为什么同步链路只碰内存（等价 Redis）
 *
 * 生产形态是"网关 → draw-service → Redis Lua → Kafka → MySQL"：同步路径只做
 * 幂等键 + 保底状态 + 扣费的原子操作，落库异步。本实现把"Redis 单 slot 串行"
 * 换成 `UserLock`（同一 userId 的任务排队），把"Lua 原子脚本"换成"锁内一段
 * 无 await 的同步代码"——**语义等价**：同用户两笔并发请求不可能交错读到同一个
 * 保底状态。区别只在跨进程失效，所以 `DRAW_ENGINE=redis` 才是生产解。
 *
 * ## 三条硬约束（改代码前先读）
 *
 * 1. **判定顺序不可调换**（01 §4.6）：幂等 → 卡池状态 → 次数上限 → 支付能力 →
 *    扣费 → 抽卡 → 落库。提前扣费再校验上限会出现"扣了钱但抽不了"。
 * 2. **保底状态只推进一次**，且用**最终稀有度**（含间隔保底抬升后的值）推进。
 * 3. **同一 requestId 只结算一次**：`DONE` 直接回放首次结果、`PENDING` 返回 30015，
 *    绝不重新抽（重新抽会换 seed，等于用户的钱买到了另一个结果）。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  DrawBatchSchema,
  DrawExecuteRequestSchema,
  DrawExecuteResultSchema,
  DrawRequestStatusSchema,
  ERROR_CODE,
} from '@aichar/shared/schema'
import type {
  DrawBatch,
  DrawExecuteRequest,
  DrawExecuteResult,
  DrawRequestStatus,
  DrawnCard,
} from '@aichar/shared/schema'
import {
  createPityState,
  createRng,
  hashSeed,
  pickPayMethod,
  rollTen,
  type PayCapabilities,
  type PoolConfig,
} from '@aichar/shared/domain'
import { PAY_TYPE } from '@aichar/shared/types'
import { RULES, requireCard, type PoolFixture } from '@aichar/game-config'
import { RuntimeConfigService } from '../../infra/runtime-config.service.js'
import { APP_CONFIG } from '../../config.js'
import { nowTs, todayKey } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { parseOrThrow } from '../../common/validate.js'
import { AssetService } from '../../infra/asset.service.js'
import { keyOf, type BatchEntity, type DrawnCardEntity, type IdemEntity } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'
import { UserLock } from '../../infra/user-lock.js'
import { ViewService } from '../../infra/view.service.js'
import { ALGORITHM_VERSION } from '../../infra/rule.js'

/** 弱网演示：PENDING 持续时长（`PENDING_DELAY_MS` 未设置时直接 DONE） */
const PENDING_DELAY_MS = APP_CONFIG.pendingDelayMs

@Injectable()
export class DrawService {
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(ViewService) private readonly view: ViewService,
    @Inject(AssetService) private readonly asset: AssetService,
    @Inject(RuntimeConfigService) private readonly config: RuntimeConfigService,
    @Inject(UserLock) private readonly lock: UserLock,
  ) {}

  private get store() {
    return this.storeService.store
  }

  /**
   * 执行抽卡。
   *
   * 整个结算跑在 `UserLock.run(userId)` 内 —— 这是本文件最关键的一行。
   * 锁的粒度是**用户**，不是卡池：不同用户互不阻塞，同一用户必然串行。
   */
  async execute(
    userId: string,
    body: unknown,
    capabilities: PayCapabilities,
  ): Promise<DrawExecuteResult | DrawRequestStatus> {
    const input = parseOrThrow(DrawExecuteRequestSchema, body)
    return this.lock.run(userId, async () => this.settle(userId, input, capabilities))
  }

  /** U07 批次详情：只能看自己的批次（越权一律 404，不泄露存在性） */
  batchOf(userId: string, batchId: string): DrawBatch {
    const batch = this.store.batches.find(
      (item) => item.batchId === batchId && item.userId === userId,
    )
    if (!batch) throw new AppError(ERROR_CODE.NOT_FOUND, '批次不存在')

    const pool = this.config.findPool(batch.poolId)
    const pity = pool
      ? this.view.pityOf(userId, pool)
      : createPityState(`unknown-${batch.poolId}`, 0)

    return DrawBatchSchema.parse({
      batchId: batch.batchId,
      poolId: batch.poolId,
      poolName: pool?.name ?? batch.poolId,
      times: batch.times,
      payType: batch.payType,
      costAmount: batch.costAmount,
      raritySummary: this.view.raritySummary(batch.cards),
      cards: batch.cards,
      pity: this.view.toDrawPity(pity, pool?.id),
      createdAt: batch.createdAt,
    })
  }

  /**
   * U08 弱网回查：**只读**幂等键，绝不触发新抽卡。
   *
   * `PENDING` 到点后在这里"提升"为 `DONE` —— 生产上是补偿扫描任务干的活
   * （01 §2.3：PENDING 正常期 15s，补偿 10s 一轮），内存实现里由读操作顺带完成，
   * 因为结果其实早已算完，缺的只是"可见性"。
   */
  requestStatus(userId: string, requestId: string): DrawRequestStatus {
    const entry = this.store.idem.get(keyOf(userId, requestId))

    if (!entry) {
      return DrawRequestStatusSchema.parse({
        state: 'FAILED',
        requestId,
        batchId: null,
        cards: null,
        pity: null,
        currency: null,
        preDeductAmount: 0,
        preDeducted: false,
        payType: null,
        estimatedDoneInMs: null,
        failReason: 'NOT_FOUND',
      })
    }

    if (entry.state === 'PENDING' && nowTs() >= entry.readyAt) entry.state = 'DONE'

    if (entry.state === 'DONE') {
      // ★ 必须逐字段映射成 U08 的形状：DONE 的 payload 是 U06 的 DrawExecuteResult，
      //   两者字段集不同，直接回放会因缺 `state` 抛 ZodError —— 表现为
      //   "钱扣了但用户永远看不到结果"（这个坑在 mock 里踩过，别再踩一次）。
      const replay = DrawExecuteResultSchema.safeParse(entry.payload)
      return DrawRequestStatusSchema.parse({
        state: 'DONE',
        requestId,
        batchId: replay.success ? replay.data.batchId : null,
        cards: replay.success ? replay.data.cards : null,
        pity: replay.success ? replay.data.pity : null,
        currency: replay.success ? replay.data.currency : null,
        preDeductAmount: entry.preDeductAmount,
        preDeducted: entry.preDeducted,
        payType: entry.payType,
        estimatedDoneInMs: 0,
        failReason: null,
      })
    }

    return DrawRequestStatusSchema.parse({
      state: entry.state,
      requestId,
      batchId: null,
      cards: null,
      pity: null,
      currency: null,
      preDeductAmount: entry.preDeductAmount,
      preDeducted: entry.preDeducted,
      payType: entry.payType,
      estimatedDoneInMs: Math.max(0, entry.readyAt - nowTs()),
      failReason: entry.failReason,
    })
  }

  // ---------------------------------------------------------------------------
  // 结算（锁内同步执行，不含任何 await）
  // ---------------------------------------------------------------------------

  private settle(
    userId: string,
    input: DrawExecuteRequest,
    capabilities: PayCapabilities,
  ): DrawExecuteResult | DrawRequestStatus {
    const idemKey = keyOf(userId, input.requestId)

    // ---- ① 幂等：同一 requestId 只结算一次
    const existing = this.store.idem.get(idemKey)
    if (existing) return this.replayIdempotent(existing, input.requestId)

    const pool = this.config.findPool(input.poolId)
    if (!pool) throw new AppError(ERROR_CODE.NOT_FOUND, '卡池不存在')
    if (input.expectedPoolVersion === undefined) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '缺少报价版本，请更新客户端并刷新卡池后重试；本次未扣费')
    }
    if (input.expectedPoolVersion !== this.config.versionOf(pool.id)) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '卡池配置或价格已更新，请刷新后确认新价格再抽取；本次未扣费')
    }

    // ---- ② 卡池状态与次数上限（顺序固定，不可提前扣费）
    this.assertPoolOpen(pool)
    const pity = this.view.pityOf(userId, pool)
    if (pity.closed) throw new AppError(ERROR_CODE.POOL_TOTAL_LIMIT)
    if (pool.totalLimit > 0 && pity.usedCount + input.times > pool.totalLimit) {
      throw new AppError(ERROR_CODE.POOL_TOTAL_LIMIT)
    }
    this.assertDailyLimit(userId, pool, input.times)

    // ---- ③ 支付能力与扣费（服务端算，不信任客户端）
    const wallet = this.asset.walletOf(userId)
    const selection = pickPayMethod({
      balances: { freeToday: wallet.freeToday, ticket: wallet.ticket, diamond: wallet.diamond },
      times: input.times,
      costSingle: pool.costSingle,
      capabilities,
      expectPayType: input.expectPayType,
    })
    if (!selection.ok) throw new AppError(selection.code as never, selection.reason)

    const at = nowTs()

    // ---- ④ 抽卡：确定性 PRNG + domain 纯函数（同 seed 必同结果）
    const seed = hashSeed(`${userId}:${input.requestId}`)
    const poolConfig = this.applyStockFilter(this.config.configOf(pool.id))

    const outcome = rollTen({
      pool: poolConfig,
      pity,
      rule: this.config.ruleOf(pool.id),
      rng: createRng(seed),
      times: input.times,
    })

    // Validate every generated card before any debit, including the memory driver.
    // A malformed/legacy configuration must not leave a charge without a result.
    for (const item of outcome.items) requireCard(item.cardId)
    this.charge(userId, pool, input, selection.payType, selection.costAmount)

    // ---- ⑤ 落状态：图鉴 / 批次 / 记录 / 保底 / 计数
    const batchId = this.store.nextId('b')
    const { cards, prevSessionDraws } = this.applyOutcome(
      userId,
      pool,
      batchId,
      input,
      outcome,
      seed,
      at,
      selection.payType,
      selection.costAmount,
    )

    // ---- ⑥ 任务进度：十连一次、免费单抽一次（各自独立，互不覆盖）
    if (input.times === 10) this.asset.bumpTask(userId, 't4')
    if (selection.payType === PAY_TYPE.FREE) this.asset.bumpTask(userId, 't2')
    // 图鉴刚刚入账，是"收集种数可能跨过 10"的唯一写点 —— 必须在这里同步，
    // 否则用户抽到 10 种却没打开图鉴页时，t5 会一直停在 0/1（进度落后于事实）。
    this.asset.syncCollectionTask(userId)

    const payload: DrawExecuteResult = DrawExecuteResultSchema.parse({
      batchId,
      algorithmVersion: ALGORITHM_VERSION,
      poolVersion: this.poolVersionOf(pool.id),
      ruleVersion: this.config.ruleOf(pool.id).ruleVersion,
      poolId: pool.id,
      times: input.times,
      payType: selection.payType,
      costAmount: selection.costAmount,
      cards,
      pity: this.view.toDrawPity(outcome.pity, pool.id),
      currency: this.view.currencySnapshot(userId),
      consumeWarn: this.consumeWarnOf(prevSessionDraws, input.times),
      queued: false,
      createdAt: at,
    })

    // 扣掉的金额（免费为 0）—— U08 回查要告诉用户"已经扣了多少"
    const preDeductAmount = selection.payType === PAY_TYPE.FREE ? 0 : selection.costAmount
    const entry: IdemEntity = {
      key: idemKey,
      userId,
      state: PENDING_DELAY_MS > 0 ? 'PENDING' : 'DONE',
      payload,
      failReason: null,
      preDeductAmount,
      preDeducted: preDeductAmount > 0,
      payType: selection.payType,
      createdAt: at,
      readyAt: at + PENDING_DELAY_MS,
    }
    this.store.idem.set(idemKey, entry)

    if (entry.state === 'PENDING') {
      // 结果已算好，只是先按 PENDING 返回；U08 到点后才能查到 DONE
      return this.pendingStatus(input.requestId, preDeductAmount, selection.payType, PENDING_DELAY_MS)
    }
    return payload
  }

  /** 幂等回放：DONE 返回首次结果；PENDING 返回 30015；FAILED 返回 30008 */
  private replayIdempotent(
    entry: IdemEntity,
    requestId: string,
  ): DrawExecuteResult | DrawRequestStatus {
    if (entry.state === 'DONE') {
      const replay = DrawExecuteResultSchema.safeParse(entry.payload)
      if (replay.success) return replay.data
      // 结果缓存丢失（生产上是 Redis 10min TTL 过期）：明确让客户端去 U08 查
      throw new AppError(ERROR_CODE.DRAW_PENDING, '抽卡结果确认中，请稍后重试')
    }
    if (entry.state === 'PENDING') {
      if (nowTs() >= entry.readyAt) {
        entry.state = 'DONE'
        const replay = DrawExecuteResultSchema.safeParse(entry.payload)
        if (replay.success) return replay.data
      }
      return this.pendingStatus(
        requestId,
        entry.preDeductAmount,
        entry.payType,
        Math.max(0, entry.readyAt - nowTs()),
      )
    }
    throw new AppError(ERROR_CODE.DRAW_BUSY, entry.failReason ?? undefined)
  }

  private pendingStatus(
    requestId: string,
    preDeductAmount: number,
    payType: 1 | 2 | 3 | null,
    estimateMs: number,
  ): DrawRequestStatus {
    return DrawRequestStatusSchema.parse({
      state: 'PENDING',
      requestId,
      batchId: null,
      cards: null,
      pity: null,
      currency: null,
      preDeductAmount,
      preDeducted: preDeductAmount > 0,
      payType,
      estimatedDoneInMs: estimateMs,
      failReason: null,
    })
  }

  /** 卡池时间窗校验（未开始 / 已结束分别对应 30001 / 30002，支持多时间窗排期） */
  private assertPoolOpen(pool: PoolFixture): void {
    const at = nowTs()
    if (pool.status !== 2) throw new AppError(ERROR_CODE.POOL_OFFLINE)
    const win = this.view.effectiveWindow(pool, at)
    if (win.startAt !== null && at < win.startAt) throw new AppError(ERROR_CODE.POOL_NOT_OPEN)
    if (win.endAt !== null && at >= win.endAt) throw new AppError(ERROR_CODE.POOL_OFFLINE)
  }

  /** 过滤已售罄的限量卡牌（若核心稀有度池被全部抽空，则视为卡池已下线） */
  private applyStockFilter(pool: PoolConfig): PoolConfig {
    const hasStock = (cardId: string): boolean => {
      const limit = this.config.stockLimitOf(pool.id, cardId)
      if (limit === undefined) return true
      const issued = this.store.records.filter(
        (row) => row.poolId === pool.id && row.cardId === cardId,
      ).length
      return issued < limit
    }
    const pool5 = pool.pool5.filter(hasStock)
    const pool4 = pool.pool4.filter(hasStock)
    const pool3 = pool.pool3.filter(hasStock)
    if (!pool5.length || !pool4.length || !pool3.length) {
      throw new AppError(ERROR_CODE.POOL_OFFLINE, '该卡池限量卡牌已售罄')
    }
    const up5 = pool.up5.filter(hasStock)
    const up4 = pool.up4.filter(hasStock)
    return {
      ...pool,
      up5,
      up4,
      off5: pool.off5.filter(hasStock),
      pool5,
      pool4,
      pool3,
      pool2: pool.pool2.filter(hasStock),
      hasUp: pool.hasUp && (up5.length > 0 || up4.length > 0),
    }
  }

  /** 每日上限：按 `userId:poolId:date` 计数，跨天自动失效 */
  private assertDailyLimit(userId: string, pool: PoolFixture, times: number): void {
    if (pool.dailyLimit <= 0) return
    const key = keyOf(userId, pool.id, todayKey())
    const counter = this.store.daily.get(key)
    if ((counter?.draws ?? 0) + times > pool.dailyLimit) {
      throw new AppError(ERROR_CODE.DAILY_LIMIT)
    }
  }

  /** 扣费：免费次数 / 抽卡券 / 钻石，整单择一，**不混扣** */
  private charge(
    userId: string,
    pool: PoolFixture,
    input: DrawExecuteRequest,
    payType: 1 | 2 | 3,
    costAmount: number,
  ): void {
    if (payType === PAY_TYPE.FREE) {
      const wallet = this.asset.walletOf(userId)
      wallet.freeToday = Math.max(0, wallet.freeToday - 1)
      return
    }
    const remark = `${pool.name} ${input.times} 抽`
    if (payType === PAY_TYPE.TICKET) {
      this.asset.deduct(userId, 2, costAmount, 'draw', input.requestId, remark)
      return
    }
    this.asset.deduct(userId, 1, costAmount, 'draw', input.requestId, remark)
  }

  /**
   * 把判定结果落成可审计的事实：图鉴增减、批次、逐抽记录、保底推进、计数。
   *
   * `createdAt` 全部取同一个时间戳 —— 同一批次内时间必须一致，否则前端按时间
   * 分组的"这批"会被拆成十条。
   */
  private applyOutcome(
    userId: string,
    pool: PoolFixture,
    batchId: string,
    input: DrawExecuteRequest,
    outcome: ReturnType<typeof rollTen>,
    seed: number,
    at: number,
    payType: 1 | 2 | 3,
    costAmount: number,
  ): { cards: DrawnCard[]; prevSessionDraws: number } {
    // 审计快照取"这一批之前"的状态：重放时用它作为初始态才能复现判定
    const snapshot = { ...this.view.pityOf(userId, pool) }

    const cards: DrawnCard[] = outcome.items.map((item, index) => {
      const { isNew } = this.own(userId, item.cardId, at)
      return this.view.toDrawnCard(item, index + 1, isNew)
    })

    // 保底推进：只在这里写一次
    this.view.setPity(userId, outcome.pity)

    const batch: BatchEntity = {
      batchId,
      userId,
      poolId: pool.id,
      requestId: input.requestId,
      times: input.times,
      payType,
      costAmount,
      seed,
      algorithmVersion: ALGORITHM_VERSION,
      poolVersion: this.poolVersionOf(pool.id),
      ruleVersion: this.config.ruleOf(pool.id).ruleVersion,
      configSnapshot: structuredClone(this.config.snapshot(pool.id)),
      raritySeq: outcome.raritySeq,
      cards,
      createdAt: at,
    }
    this.store.batches.unshift(batch)

    // 逐抽记录：同一批次内 seq 升序，跨批次新在前（前端按批次分组展示）
    const drawIndexBase = outcome.pity.totalDrawCount - outcome.items.length
    const rows = cards.map((card, index) => ({
      recordId: this.store.nextId('r'),
      userId,
      batchId,
      seq: card.seq,
      poolId: pool.id,
      poolName: pool.name,
      cardId: card.cardId,
      cardName: card.name,
      rarity: card.rarity,
      isUp: card.isUp,
      isNew: card.isNew,
      isPityTriggered: card.isPityTriggered,
      pityType: card.pityType,
      drawIndex: drawIndexBase + index + 1,
      seed,
      pitySnapshot: snapshot,
      algorithmVersion: ALGORITHM_VERSION,
      poolVersion: this.poolVersionOf(pool.id),
      ruleVersion: this.config.ruleOf(pool.id).ruleVersion,
      createdAt: at,
    }))
    this.store.records.unshift(...rows)

    // 计数：每日 / 会话（理性消费阈值判定要用会话口径）
    const dateKey = todayKey(at)
    const dailyKey = keyOf(userId, pool.id, dateKey)
    const daily = this.store.daily.get(dailyKey) ?? { userId, date: dateKey, draws: 0 }
    daily.draws += outcome.items.length
    this.store.daily.set(dailyKey, daily)

    const sessionKey = keyOf(userId, `s:${dateKey}`)
    const session = this.store.counter.get(sessionKey) ?? {
      userId,
      sessionKey,
      draws: 0,
      restUntil: null,
    }
    const prevSessionDraws = session.draws
    session.draws += outcome.items.length
    this.store.counter.set(sessionKey, session)

    return { cards, prevSessionDraws }
  }

  /** 图鉴入账：首得标记 + 数量累加；返回本次是否新卡 */
  private own(userId: string, cardId: string, at: number): { isNew: boolean } {
    const key = keyOf(userId, cardId)
    const existing = this.store.owned.get(key)
    if (!existing) {
      this.store.owned.set(key, {
        userId,
        cardId,
        count: 1,
        isNew: true,
        firstObtainedAt: at,
        lastObtainedAt: at,
      })
      return { isNew: true }
    }
    existing.count += 1
    existing.lastObtainedAt = at
    return { isNew: false }
  }

  /** 跨阈值才弹窗：`prev < T && prev + times >= T`（不是 equals） */
  private consumeWarnOf(prevSessionDraws: number, times: number) {
    let level = 0
    for (const threshold of RULES.warnThresholds) {
      if (prevSessionDraws < threshold && prevSessionDraws + times >= threshold) {
        level = Math.max(level, threshold <= 50 ? 1 : 2)
      }
    }
    return level > 0 ? this.view.warnCopyOf(level) : null
  }

  private poolVersionOf(poolId: string): number {
    return this.config.versionOf(poolId)
  }
}
