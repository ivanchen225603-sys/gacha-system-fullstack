/**
 * 记录与统计 handler：U09 / U10 / U11（01 §5.2.3）。
 */
import {
  DrawRecordDetailSchema,
  DrawRecordListSchema,
  DrawStatsSchema,
  ERROR_CODE,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import { RARITY } from '@aichar/shared/types'
import { ALL_CARD_IDS, findPool } from '../fixtures/index.js'
import { getStore } from '../store.js'
import { paginate } from '../paginate.js'
import { scenarioIs } from '../scenario.js'
import { now } from '../view.js'
import type { MockRequest } from '../handler-types.js'

/** U09 抽卡记录（游标分页） */
export function listRecords(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const rarity = request.query.rarity ? Number(request.query.rarity) : null
  const poolId = request.query.poolId ?? null

  const filtered = store.records
    .filter((row) => (rarity ? row.rarity === rarity : true))
    .filter((row) => (poolId ? row.poolId === poolId : true))

  const paged = paginate(
    scenarioIs('empty') ? [] : filtered,
    request.query.cursor,
    Number(request.query.size ?? 20),
  )
  return ok(DrawRecordListSchema.parse(paged), at)
}

/** U10 流水详情（含可复现四要素，普通用户脱敏由前端决定是否展示） */
export function recordDetail(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const record = store.records.find((row) => row.recordId === request.params.recordId)
  if (!record) return fail(ERROR_CODE.NOT_FOUND, at)
  const batch = store.batches.find((item) => item.batchId === record.batchId)
  const snapshot = batch?.pitySnapshot
  const data = DrawRecordDetailSchema.parse({
    record,
    seed: batch?.seed ?? 0,
    algorithmVersion: batch?.algorithmVersion ?? 'unknown',
    pitySnapshot: {
      pityGroup: snapshot?.pityGroup ?? 'limited_s1',
      sinceLastSsr: snapshot?.sinceLastSsr ?? 0,
      sinceLastSrAbove: snapshot?.sinceLastSrAbove ?? 0,
      upMissCount: snapshot?.upMissCount ?? 0,
      usedCount: snapshot?.usedCount ?? 0,
    },
    poolVersion: batch?.poolVersion ?? 1,
    drawIndex: record.drawIndex,
  })
  return ok(data, at)
}

/** U11 抽卡统计（统计页 + 理性消费"查看统计"出口共用） */
export function drawStats(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const rows = store.records

  const ssr = rows.filter((row) => row.rarity === RARITY.SSR).length
  const sr = rows.filter((row) => row.rarity === RARITY.SR).length
  const r = rows.filter((row) => row.rarity === RARITY.R).length
  const n = rows.filter((row) => row.rarity === RARITY.N).length
  const total = rows.length

  const byPoolMap = new Map<string, { poolName: string; draws: number; ssr: number }>()
  for (const batch of store.batches) {
    const name = findPool(batch.poolId)?.name ?? batch.poolId
    const current = byPoolMap.get(batch.poolId) ?? { poolName: name, draws: 0, ssr: 0 }
    for (const card of batch.cards) {
      current.draws += 1
      if (card.rarity === RARITY.SSR) current.ssr += 1
    }
    byPoolMap.set(batch.poolId, current)
  }

  const owned = Object.keys(store.inventory).length
  const totalCost = store.batches.reduce(
    (acc, batch) => {
      if (batch.payType === 3) acc.diamond += batch.costAmount
      if (batch.payType === 2) acc.ticket += batch.costAmount
      return acc
    },
    { diamond: 0, ticket: 0 },
  )

  // 5 星平均垫抽：按 SSR 出现位置的间距计算（没有样本时给 0，不编造数字）
  const ssrIndexes = rows
    .filter((row) => row.rarity === RARITY.SSR)
    .map((row) => row.drawIndex)
    .sort((a, b) => a - b)
  let avgPity = 0
  if (ssrIndexes.length === 1) {
    avgPity = ssrIndexes[0] ?? 0
  } else if (ssrIndexes.length > 1) {
    const gaps: number[] = []
    for (let i = 1; i < ssrIndexes.length; i += 1) gaps.push((ssrIndexes[i] ?? 0) - (ssrIndexes[i - 1] ?? 0))
    avgPity = Number((gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(1))
  }

  const data = DrawStatsSchema.parse({
    totalDraws: total,
    ssrCount: ssr,
    srCount: sr,
    rCount: r,
    nCount: n,
    ssrRate: total ? ssr / total : 0,
    avgPityForSsr: avgPity,
    totalDiamondCost: totalCost.diamond,
    totalTicketCost: totalCost.ticket,
    collectRate: {
      owned,
      total: ALL_CARD_IDS.length,
      percent: ALL_CARD_IDS.length ? owned / ALL_CARD_IDS.length : 0,
    },
    byRarity: { r2: n, r3: r, r4: sr, r5: ssr },
    byPool: [...byPoolMap.entries()].map(([poolId, value]) => ({
      poolId,
      poolName: value.poolName,
      draws: value.draws,
      ssr: value.ssr,
    })),
  })
  return ok(data, at)
}
