/**
 * 后台运营域（B10~B16）：流水查询 / 一键重放 / 库存 / 看板 / 实时 / 审计日志。
 *
 * 这里的接口全是**只读聚合**（B13 库存调整除外），所以不需要用户串行锁；
 * 但要注意它们扫的是全量 `records`，数据量一大就会拖慢主链路 ——
 * 生产上 B10 走 ES、B14 走预聚合表（01 §5.3 已注明），本实现是"逻辑正确的小数据版"。
 */
import { Inject, Injectable } from '@nestjs/common'
import { createRng, rollTen, DEFAULT_PITY_RULE } from '@aichar/shared/domain'
import type { PityState, PoolConfig } from '@aichar/shared/domain'
import { ERROR_CODE } from '@aichar/shared/schema'
import { RARITY, type Rarity } from '@aichar/shared/types'
import { POOLS, findPool } from '@aichar/game-config'
import { nowTs, paginate, todayKey } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { optInt, pageSize, parseOrThrow } from '../../common/validate.js'
import { METRICS } from '../../infra/metrics.js'
import { RULE, POOL_CONFIGS } from '../../infra/rule.js'
import { StoreService } from '../../infra/store.service.js'
import {
  AdminOverviewSchema,
  AdminRealtimeSchema,
  AdminRecordListSchema,
  AdminReplayResultSchema,
  AdminStockAdjustRequestSchema,
  AdminStockAdjustResultSchema,
  AdminStockListSchema,
  AuditLogListSchema,
} from './admin.schema.js'
import { AdminStateService } from './admin.state.js'

@Injectable()
export class AdminOpsService {
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(AdminStateService) private readonly state: AdminStateService,
  ) {}

  private get store() {
    return this.storeService.store
  }

  // -------------------------------------------------------------------------
  // B10 流水查询
  // -------------------------------------------------------------------------

  listRecords(query: Record<string, unknown>) {
    const userId = typeof query.userId === 'string' ? query.userId : ''
    const requestId = typeof query.requestId === 'string' ? query.requestId : ''
    const batchById = new Map(this.store.batches.map((batch) => [batch.batchId, batch]))
    const poolId = typeof query.poolId === 'string' ? query.poolId : ''
    const cardId = typeof query.cardId === 'string' ? query.cardId : ''
    const rarity = optInt(query.rarity)
    const from = optInt(query.from)
    const to = optInt(query.to)

    const rows = this.store.records
      .filter((row) => !requestId || batchById.get(row.batchId)?.requestId === requestId)
      .filter((row) => (userId ? row.userId === userId : true))
      .filter((row) => (poolId ? row.poolId === poolId : true))
      .filter((row) => (cardId ? row.cardId === cardId : true))
      .filter((row) => (rarity === null ? true : row.rarity === rarity))
      .filter((row) => (from === null ? true : row.createdAt >= from))
      .filter((row) => (to === null ? true : row.createdAt <= to))
      .map((row) => ({
        requestId: batchById.get(row.batchId)?.requestId ?? '',
        ruleVersion: row.ruleVersion ?? batchById.get(row.batchId)?.ruleVersion ?? null,
        poolVersion: row.poolVersion,
        pitySnapshot: row.pitySnapshot,
        recordId: row.recordId,
        userId: row.userId,
        uid: this.store.users.get(row.userId)?.uid ?? '',
        batchId: row.batchId,
        seq: row.seq,
        poolId: row.poolId,
        poolName: row.poolName,
        cardId: row.cardId,
        cardName: row.cardName,
        rarity: row.rarity as Rarity,
        isUp: row.isUp,
        isPityTriggered: row.isPityTriggered,
        pityType: row.pityType,
        drawIndex: row.drawIndex,
        createdAt: row.createdAt,
      }))

    const paged = paginate(rows, query.cursor as string | undefined, pageSize(query.size, 50))
    return AdminRecordListSchema.parse({ ...paged, total: rows.length })
  }

  // -------------------------------------------------------------------------
  // B11 一键重放
  // -------------------------------------------------------------------------

  /**
   * 一键重放：用落库的 `seed` + `pitySnapshot` 重跑同一批，比对 `raritySeq`。
   *
   * 这是"可审计"的**唯一证明方式** —— 只存 seed 不存快照是没法重放的
   * （初始保底计数不同，结果必然不同）。一致率 100% 才能说"抽卡结果可复现"。
   */
  replay(recordId: string, operator: string) {
    const record = this.store.records.find((row) => row.recordId === recordId)
    if (!record) throw new AppError(ERROR_CODE.NOT_FOUND, '记录不存在')

    const batch = this.store.batches.find((item) => item.batchId === record.batchId)
    if (!batch) throw new AppError(ERROR_CODE.NOT_FOUND, '批次不存在')

    if (!batch.configSnapshot && batch.poolVersion !== 1) throw new AppError(ERROR_CODE.CONFIG_INVALID, '历史记录缺少配置快照，无法可靠重放')

    const poolConfig =
      batch.configSnapshot?.pool ?? POOL_CONFIGS.find((config) => config.id === batch.poolId) ??
      (this.fallbackPoolConfig(batch.poolId) as PoolConfig | undefined)
    if (!poolConfig) throw new AppError(ERROR_CODE.CONFIG_INVALID, '卡池配置已不存在，无法重放')

    // 快照取该批次第一条记录的 `pitySnapshot`（= 这一批**之前**的状态）
    const snapshotRow = this.store.records.find((row) => row.batchId === batch.batchId)
    const snapshot: PityState = snapshotRow?.pitySnapshot ?? {
      ...DEFAULT_PITY_RULE,
      pityGroup: poolConfig.pityGroup,
      totalDrawCount: 0,
      usedCount: 0,
      sinceLastSsr: 0,
      sinceLastSrAbove: 0,
      softPityCounter: 0,
      upMissCount: 0,
      lastSsrCardId: null,
      closed: false,
      totalLimit: poolConfig.totalLimit,
    } as unknown as PityState

    const replayed = rollTen({
      pool: poolConfig,
      pity: { ...snapshot, totalLimit: poolConfig.totalLimit },
      rule: batch.configSnapshot?.rule ?? RULE,
      rng: createRng(batch.seed),
      times: batch.times,
    })

    const storedSeq = batch.raritySeq
    const replayedSeq = replayed.raritySeq
    const length = Math.max(storedSeq.length, replayedSeq.length)
    const diffs: Array<{ seq: number; stored: number | null; replayed: number | null }> = []
    for (let i = 0; i < length; i += 1) {
      const stored = storedSeq[i] ?? null
      const replayedValue = replayedSeq[i] ?? null
      if (stored !== replayedValue) diffs.push({ seq: i + 1, stored, replayed: replayedValue })
    }

    this.state.log({
      operator,
      action: 'replay',
      targetType: 'draw_record',
      targetId: recordId,
      after: { consistent: diffs.length === 0 },
      reason: '一键重放校验',
    })

    return AdminReplayResultSchema.parse({
      recordId,
      batchId: batch.batchId,
      consistent: diffs.length === 0,
      seed: batch.seed,
      algorithmVersion: batch.algorithmVersion,
      poolVersion: batch.poolVersion,
      ruleVersion: batch.ruleVersion ?? null,
      configurationSource: batch.configSnapshot ? 'recorded-snapshot' : 'legacy-static-fixture',
      storedSeq,
      replayedSeq,
      diffs,
      replayedAt: nowTs(),
    })
  }

  // -------------------------------------------------------------------------
  // B12 / B13 库存
  // -------------------------------------------------------------------------

  listStocks() {
    const list = [...this.state.stocks.entries()].map(([key, totalStock]) => {
      const [poolId, cardId] = key.split(':') as [string, string]
      const pool = findPool(poolId)
      const card = this.state.cards.get(cardId)
      const issued = this.store.records.filter(
        (row) => row.poolId === poolId && row.cardId === cardId,
      ).length
      return {
        poolId,
        poolName: pool?.name ?? poolId,
        cardId,
        cardName: card?.name ?? cardId,
        rarity: (card?.rarity ?? 3) as Rarity,
        totalStock,
        issued,
        remaining: Math.max(0, totalStock - issued),
      }
    })
    return AdminStockListSchema.parse({ list })
  }

  adjustStock(poolId: string, cardId: string, body: unknown, operator: string) {
    const input = parseOrThrow(AdminStockAdjustRequestSchema, body)
    const pool = this.state.requirePool(poolId)
    const card = this.state.requireCard(cardId)

    const key = `${poolId}:${cardId}`
    const before = this.state.stocks.get(key) ?? 0
    const next = before + input.delta
    if (next < 0) throw new AppError(ERROR_CODE.CONFIG_INVALID, '调整后库存不能为负数')

    this.state.stocks.set(key, next)
    this.state.log({
      operator,
      action: 'adjust_stock',
      targetType: 'card_stock',
      targetId: key,
      before: { totalStock: before },
      after: { totalStock: next },
      reason: `${input.reason}（审批单 ${input.approvalId}）`,
    })

    const issued = this.store.records.filter(
      (row) => row.poolId === poolId && row.cardId === cardId,
    ).length
    return AdminStockAdjustResultSchema.parse({
      poolId: pool.id,
      cardId: card.id,
      totalStock: next,
      remaining: Math.max(0, next - issued),
      adjustedAt: nowTs(),
    })
  }

  // -------------------------------------------------------------------------
  // B14 看板 / B15 实时
  // -------------------------------------------------------------------------

  overview(days = 7) {
    const since = nowTs() - days * 86_400_000
    const rows = this.store.records.filter((row) => row.createdAt >= since)
    const activeUsers = new Set(rows.map((row) => row.userId))

    const n = countByRarity(rows, RARITY.N)
    const ssr = rows.filter((row) => row.rarity === RARITY.SSR).length
    const sr = rows.filter((row) => row.rarity === RARITY.SR).length
    const r = countByRarity(rows, RARITY.R)
    const total = rows.length
    const pityTriggered = rows.filter((row) => row.isPityTriggered).length

    // 钻石消耗只统计 payType=3 的批次（券与免费不算营收口径）
    const diamondCost = this.store.batches
      .filter((batch) => batch.createdAt >= since && batch.payType === 3)
      .reduce((sum, batch) => sum + batch.costAmount, 0)

    const byPool = new Map<string, { poolName: string; draws: number; ssr: number }>()
    for (const row of rows) {
      const current = byPool.get(row.poolId) ?? { poolName: row.poolName, draws: 0, ssr: 0 }
      current.draws += 1
      if (row.rarity === RARITY.SSR) current.ssr += 1
      byPool.set(row.poolId, current)
    }

    return AdminOverviewSchema.parse({
      rangeDays: days,
      dau: activeUsers.size,
      totalUsers: this.store.users.size,
      drawBatches: new Set(rows.map((row) => row.batchId)).size,
      totalDraws: total,
      ssrCount: ssr,
      srCount: sr,
      ssrRate: total ? ssr / total : 0,
      srRate: total ? sr / total : 0,
      pityTriggerRate: total ? pityTriggered / total : 0,
      drawsPerUser: activeUsers.size ? Number((total / activeUsers.size).toFixed(2)) : 0,
      arpuDiamond: activeUsers.size ? Number((diamondCost / activeUsers.size).toFixed(2)) : 0,
      revenueNote: '无真实支付通道，ARPU 以"钻石消耗 / 活跃用户"计',
      byRarity: { r2: n, r3: r, r4: sr, r5: ssr },
      byPool: [...byPool.entries()].map(([poolId, value]) => ({ poolId, ...value })),
    })
  }

  realtime() {
    const snapshot = METRICS.snapshot(60)
    return AdminRealtimeSchema.parse({
      ...snapshot,
      redisWatermark: null,
      dbWatermark: null,
      note: '单实例进程内指标；多 Pod 部署时 P99 以网关/APM 汇总为准',
    })
  }

  // -------------------------------------------------------------------------
  // B16 审计日志
  // -------------------------------------------------------------------------

  auditLogs(query: Record<string, unknown>) {
    const operator = typeof query.operator === 'string' ? query.operator : ''
    const action = typeof query.action === 'string' ? query.action : ''
    const targetType = typeof query.targetType === 'string' ? query.targetType : ''
    const from = optInt(query.from)
    const to = optInt(query.to)

    const rows = this.state.audit
      .filter((row) => (operator ? row.operator === operator : true))
      .filter((row) => (action ? row.action.startsWith(action) : true))
      .filter((row) => (targetType ? row.targetType === targetType : true))
      .filter((row) => (from === null ? true : row.createdAt >= from))
      .filter((row) => (to === null ? true : row.createdAt <= to))

    return AuditLogListSchema.parse(
      paginate(rows, query.cursor as string | undefined, pageSize(query.size, 50)),
    )
  }

  /** 看板辅助：今天的抽卡总量（首页小卡片用） */
  todayDraws(): number {
    return this.store.records.filter((row) => todayKey(row.createdAt) === todayKey()).length
  }

  // -------------------------------------------------------------------------

  /**
   * 卡池已从配置里下线时，用 admin 里的草稿还原一个 `PoolConfig`，
   * 否则历史记录会永远无法重放（"下线的池子就不给审计"是不可接受的）。
   */
  private fallbackPoolConfig(poolId: string): PoolConfig | undefined {
    const pool = this.state.pools.get(poolId)
    if (pool) {
      return {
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
        pool2: pool.pool2,
      }
    }
    const fixture = POOLS.find((item) => item.id === poolId || item.code === poolId)
    if (!fixture) return undefined
    return {
      ...fixture,
    } as PoolConfig
  }
}

/** 小工具：按稀有度计数（避免每处都写一遍 filter().length） */
function countByRarity(rows: Array<{ rarity: number }>, rarity: number): number {
  return rows.filter((row) => row.rarity === rarity).length
}
